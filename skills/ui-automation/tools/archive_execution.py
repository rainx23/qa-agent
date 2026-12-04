"""Archive a completed UI task without changing its P1 baseline or raw outcomes."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

STATUS = {"PASS", "FAIL", "BLOCKED", "MANUAL", "PENDING", "UNCONFIRMED", "IGNORE"}
VERSION = re.compile(r"\d{8}-v[1-9]\d*")
def sha(data):
    return hashlib.sha256(data).hexdigest()
def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))
def local(root, ref):
    p = Path(ref)
    if p.is_absolute() or p.drive or ".." in p.parts:
        raise ValueError("unsafe relative reference")
    p = (root / p).resolve()
    if not p.is_relative_to(root.resolve()) or not p.is_file():
        raise ValueError("missing or unsafe source: " + ref)
    return p
def require(condition, message):
    if not condition:
        raise ValueError(message)
def baseline(root, version):
    require(VERSION.fullmatch(version), "invalid baseline version")
    mpath = local(root, f"versions/{version}/manifest.json")
    m = load(mpath)
    require(m["version_id"] == version, "manifest version mismatch")
    artifacts = {}
    for role in ("markdown", "oracle"):
        matches = [a for a in m["artifacts"] if a["category"] == "testcases" and a["role"] == role]
        require(len(matches) == 1, "missing or ambiguous P1 artifact")
        a = matches[0]
        require(sha(local(root, a["path"]).read_bytes()) == a["sha256"], "P1 artifact SHA mismatch")
        artifacts[role] = a
    md = local(root, artifacts["markdown"]["path"]).read_text(encoding="utf-8-sig")
    matches = list(re.finditer(r"(?m)^### (.+)\n<!-- qa_case_id: ([A-Za-z0-9_.-]+) -->\s*$", md))
    cases = {}
    for match in matches:
        end = re.search(r"(?m)^#{1,3} ", md[match.end():])
        body = md[match.end():match.end()+end.start()] if end else md[match.end():]
        require(match[2] not in cases, "duplicate Markdown Case ID")
        cases[match[2]] = {"title": match[1], "design": body.strip()}
    revisions = {c["case_id"]: str(c["revision"]) for c in m["case_snapshot"] if c.get("status") != "retired"}
    require(set(cases) == set(revisions) and len(cases) == m["case_count"], "P1 case inventory mismatch")
    return m, cases, revisions, {"manifest_sha256": sha(mpath.read_bytes()), "artifacts": artifacts}
def receipt_matches(expected, actual):
    if isinstance(expected, dict):
        return isinstance(actual, dict) and bool(expected) and all(k in actual and receipt_matches(v, actual[k]) for k,v in expected.items())
    if isinstance(expected, list):
        return isinstance(actual, list) and len(expected) == len(actual) and all(receipt_matches(a,b) for a,b in zip(expected,actual))
    return type(expected) is type(actual) and expected == actual

def substantive(expected):
    if isinstance(expected, dict):
        return any(k not in {"status","reason","actions","elapsed_ms","before","beforeCount","beforeWidth","beforeState","fromIndex","semanticMatch"} and substantive(v) for k,v in expected.items())
    if isinstance(expected, list):
        return bool(expected) and any(substantive(v) for v in expected)
    return isinstance(expected,(int,float,bool,str))

def valid_result_expectation(expected):
    if isinstance(expected,dict) and set(expected)=={'interaction'} and isinstance(expected['interaction'],dict) and expected['interaction']=={'matches':True}:
        return "scoped-dom-assert"
    if isinstance(expected,dict) and set(expected)=={'canvas'} and isinstance(expected['canvas'],dict) and set(expected['canvas'])=={'selection'}:
        selection=expected['canvas']['selection']
        if isinstance(selection,dict) and 0<len(selection)<=3 and set(selection)<={'count','rowCount','all'} and all(
            (type(v) is int and 0<=v<=1000) if k in {'count','rowCount'} else type(v) is bool for k,v in selection.items()):
            return "scoped-canvas-selection"
    return None
def adverse_receipt(v):
    if isinstance(v,dict):
        return (v.get("status") not in (None,"READY") or v.get("matches") is False or v.get("filterMatches") is False
                or any(adverse_receipt(x) for x in v.values()))
    return isinstance(v,list) and any(adverse_receipt(x) for x in v)

def archive(project, requirement, version, archive_version, journal, details):
    project, requirement = project.resolve(), requirement.resolve()
    require(requirement.is_relative_to((project/"output").resolve()), "requirement must be in output")
    require(VERSION.fullmatch(archive_version), "invalid archive version")
    m, cases, revisions, source = baseline(requirement, version)
    require(str(details["requirement_id"]) == str(m["requirement"]["id"]) and details["case_version"] == version, "detail baseline mismatch")
    journal = journal.resolve()
    task_root=(project/".qa-work"/"ui-execution").resolve()
    require(journal.name=="events.jsonl" and journal.parent.parent==task_root, "journal must belong to one current task")
    require(not (journal.parent/"owner.lock").exists() and not (journal.parent/"owner.lock.guard").exists(), "journal still owned")
    reviewed_root=(journal.parent/"reviewed-evidence").resolve()
    require(reviewed_root.is_relative_to(journal.parent), "unsafe reviewed evidence directory")
    raw = journal.read_bytes()
    require(details.get("journal_sha256") == sha(raw), "journal SHA mismatch")
    require(raw.endswith(b"\n"), "journal not complete")
    events = [json.loads(line) for line in raw.splitlines()]
    last, unknown, observations, skipped = {}, set(), {}, set()
    journal_version = 1
    plan = None
    raw_assertions = {}
    op_states = {}
    op_scopes = {}
    op_action_hashes = {}
    skipped_action_hashes = set()
    legacy_skipped_write = False
    skipped_scopes = set()
    for i, event in enumerate(events, 1):
        kind = event["type"]
        if kind == "journal-version":
            require(i == 1 and event["version"] == 2, "invalid journal version")
            journal_version = 2
        elif kind == "execution-plan":
            require(plan is None and not observations and not last and not op_states, "invalid or late execution plan")
            plan = event["plan"]
            require(plan["manifest_sha256"] == source["manifest_sha256"] and plan["case_version"] == version, "frozen baseline mismatch")
            require(isinstance(plan["cases"],list), "invalid planned cases")
            planned = {c["case_id"]: c for c in plan["cases"]}
            require(len(planned) == len(plan["cases"]) and set(planned) == set(cases), "frozen case inventory mismatch")
            for cid,c in planned.items():
                ids=c["assertions"]
                require(c["revision"] == revisions[cid] and isinstance(ids,list) and bool(ids) and len(ids)==len(set(ids)) and
                        all(isinstance(a,str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}",a) and a!="case-final" for a in ids),
                        "invalid frozen assertion inventory")
        elif kind == "observation":
            require(event["id"] not in observations, "duplicate observation")
            observations[event["id"]] = (i, event)
        elif kind == "intent":
            ah=event.get("action_hash")
            scope=event.get("scope",{})
            version=event.get("action_hash_version")
            require("action_hash_version" not in event or type(version) is int and version in (2,3,4), "unknown action hash version")
            require(isinstance(scope,dict), "invalid operation scope")
            scope_key=(scope.get("case_id"),scope.get("revision"),scope.get("assertion_id"))
            require(not legacy_skipped_write and (not skipped_action_hashes or version==4) and
                    ah not in skipped_action_hashes and scope_key not in skipped_scopes, "unresolved action replay")
            require(event["id"] not in op_states, "duplicate operation intent")
            expected_scope=None
            if "scope" in event:
                if scope.get("role")=="shared" and set(scope)=={"role"}:
                    expected_scope="shared"
                elif scope.get("role")=="action" and set(scope)=={"role","case_id","revision","assertion_id"}:
                    cid,rev,aid=scope_key
                    require(plan is not None and cid in planned and rev==planned[cid]["revision"] and aid in planned[cid]["assertions"], "invalid action scope")
                    expected_scope=f"{cid}:{rev}:{aid}"
                else:
                    raise ValueError("invalid action scope")
                require(plan is not None,"invalid action scope")
            require(version not in (3,4) or plan is None or "scope" in event, "action scope required")
            if version is not None:
                require(isinstance(ah,str) and re.fullmatch(r"[a-f0-9]{64}",ah) is not None, "invalid action hash")
                require(event.get("action_scope")==expected_scope, "invalid action scope")
                if version==4: op_action_hashes[event["id"]]=ah
            op_states[event["id"]] = "UNKNOWN"
            op_scopes[event["id"]]=scope
            unknown.add(event["id"])

        elif kind == "receipt" and event["state"] != "UNKNOWN":
            unknown.discard(event["id"])
            op_states[event["id"]] = event["state"]
        elif kind == "reconcile":
            unknown.discard(event["id"])
            op_states[event["id"]] = event["outcome"]
            if event["outcome"] == "UNRESOLVED_SKIP":
                skipped.add(event["id"])
                ah=op_action_hashes.get(event["id"])
                if ah:
                    skipped_action_hashes.add(ah)
                else:
                    legacy_skipped_write=True
                scope=op_scopes.get(event["id"],{})
                if scope.get("role")=="action":
                    skipped_scopes.add((scope.get("case_id"),scope.get("revision"),scope.get("assertion_id")))
        elif kind == "case":
            cid = event["case_id"]
            require(cid in cases and str(event["revision"]) == revisions[cid], "checkpoint case/revision mismatch")
            require(event["status"] in STATUS, "invalid checkpoint status")
            require(all(oid in observations for oid in event.get("observation_ids", [])), "checkpoint observation missing")
            aid=event["assertion_id"]
            if plan is not None:
                require(aid=="case-final" or aid in planned[cid]["assertions"], "unplanned assertion")
                require(event["status"]!="IGNORE" or event.get("reason")=="USER_EXCLUDED", "ignore requires user exclusion")
                for oid in event.get("observation_ids",[]):
                    o=observations[oid][1];sc=o.get("scope",{})
                    require(sc.get("role")=="shared" or (sc.get("case_id")==cid and sc.get("revision")==revisions[cid] and
                            (aid=="case-final" or sc.get("assertion_id")==aid)), "observation scope mismatch")
            if event["status"]!="IGNORE":
                raw_assertions[cid,aid]=(i,event)
            last[cid, aid] = (i, event)
    require(not unknown, "unresolved operation; reconcile before final archive")
    require(journal_version == 2 and plan is not None, "legacy journal is read-only; frozen execution plan required for new archive")
    def zero_actions(v):
        if isinstance(v,dict):
            return all(type(x) is int and x==0 if k=="actions" else zero_actions(x) for k,x in v.items())
        if isinstance(v,list): return all(zero_actions(x) for x in v)
        return True

    def result_evidence(cid,aid,event):
        results=[]
        require(not any(op_states[oid] not in {"RECORDED","CONFIRMED_APPLIED"} and sc.get("case_id")==cid and sc.get("assertion_id")==aid
                        for oid,sc in op_scopes.items()), "unconfirmed scoped operation")
        for oid in event.get("observation_ids",[]):
            _,o=observations[oid];sc=o.get("scope",{});r=o["receipt"]
            require(o.get("operation_id") is None or op_states.get(o["operation_id"]) in {"RECORDED","CONFIRMED_APPLIED"}, "unconfirmed result operation")
            if sc.get("role")!="result":
                continue
            expected=sc.get("expected_receipt")
            evidence_kind=valid_result_expectation(expected)
            if evidence_kind=="scoped-dom-assert":
                inner=r.get("interaction",{})
                require(o.get("action")=="interact" and o.get("result_source")==evidence_kind and
                        r.get("reason") in {"ASSERTION_MATCHED","OPTION_STATES_CONFIRMED"} and inner.get("matches") is True,
                        "result evidence must be a scoped DOM assertion")
            elif evidence_kind=="scoped-canvas-selection":
                inner=r.get("canvas",{})
                require(o.get("action")=="canvas-probe" and o.get("result_source")==evidence_kind and
                        r.get("reason")=="SELECTION_STATE_OBSERVED" and isinstance(inner.get("selection"),dict),
                        "result evidence must be a scoped Canvas selection readback")
            else:
                raise ValueError("unsupported result expectation")
            require("operation_id" not in o and "operation_state" not in o and
                    "operation_id" not in r and "operation_state" not in r and
                    type(inner.get("actions")) is int and inner["actions"]==0 and zero_actions(r) and
                    inner.get("reason",r.get("reason"))==r.get("reason"), "result evidence must be read-only")
            require(r.get("status")=="READY" and not adverse_receipt(r) and receipt_matches(expected,r),
                    "result receipt does not support PASS")
            results.append(oid)
        require(bool(results), "missing independent result evidence: "+cid+"/"+aid)

    require(set(details["cases"]) == set(cases), "detail inventory mismatch")
    require(details.get("evidence_reviewed") is True, "explicit local evidence review required")
    target = requirement/"ui-execution"/archive_version
    require(not target.exists(), "archive version already exists")
    files, rows = {}, []
    for cid, design in cases.items():
        require((cid,"case-final") in last, "missing final checkpoint: "+cid)
        line, final = last[cid,"case-final"]
        d = details["cases"][cid]
        actual = final["status"]
        require(actual != "PENDING", "pending case: "+cid)
        assertion_ids=planned[cid]["assertions"]
        require(all((cid,aid) in last for aid in assertion_ids), "missing frozen assertion: "+cid)
        require(all(last[cid,aid][1]["status"]!="PENDING" for aid in assertion_ids), "pending assertion: "+cid)
        for aid in assertion_ids:
            e=last[cid,aid][1]
            if e["status"]=="PASS":
                result_evidence(cid,aid,e)
        effective=[last[cid,aid][1]["status"] for aid in assertion_ids]
        ignored=[aid for aid in assertion_ids if last[cid,aid][1]["status"]=="IGNORE"]
        if actual=="PASS":
            approved_refs={oid for aid in assertion_ids if last[cid,aid][1]["status"]=="PASS" for oid in last[cid,aid][1].get("observation_ids",[])}
            require(set(final.get("observation_ids",[]))<=approved_refs, "case-final references evidence outside passed assertions")
            require(all(v in {"PASS","IGNORE"} for v in effective) and "PASS" in effective,
                    "unresolved assertion conflicts with case PASS: "+cid)
        effective_status=next((x for x in ("FAIL","BLOCKED","MANUAL","UNCONFIRMED","PENDING") if x in effective),
                              "PASS" if "PASS" in effective else "IGNORE")
        require(actual==effective_status, "case-final disagrees with assertion results")
        if ignored:
            require(isinstance(d.get("assertion_dispositions"),dict) and all(isinstance(d["assertion_dispositions"].get(a),str) and
                    d["assertion_dispositions"][a].strip() for a in ignored), "ignored assertion requires explicit user disposition")
        # Retain execution facts separately from scope-limited user acceptance.
        raw_statuses=[raw_assertions[cid,a][1]["status"] if (cid,a) in raw_assertions else "UNCONFIRMED" for a in assertion_ids]
        raw_actual=next((x for x in ("FAIL","BLOCKED","MANUAL","UNCONFIRMED","PENDING") if x in raw_statuses),actual)
        if not ignored and actual=="PASS":
            require(raw_actual=="PASS", "raw assertion conflicts with case PASS")

        disposition = d.get("disposition", actual)
        require(disposition == actual or (disposition == "IGNORE" and bool(d.get("disposition_reason"))), "invalid disposition")
        for k in ("actions", "observed", "scope"):
            require(isinstance(d.get(k), str) and d[k].strip(), "missing case detail: "+k)
        refs = []
        checkpoints = []
        for (case_id, aid), (n, e) in last.items():
            if case_id != cid:
                continue
            # All frozen assertions are visible; details cannot hide any of them.
            if journal_version == 2 and actual == "PASS" and aid != "case-final":
                require(e["status"] in {"PASS", "IGNORE"}, "unresolved assertion conflicts with case PASS: "+cid+"/"+aid)
                if e["status"] == "IGNORE":
                    require(bool(e.get("reason")), "ignored assertion requires reason: "+cid+"/"+aid)
            ref = e["evidence_ref"]
            src = local(project, ref)
            if src == journal.resolve():
                name = "evidence/events.jsonl"
            elif ref not in files:
                require(src.is_relative_to(reviewed_root), "evidence outside current task reviewed directory")
                require(src.suffix.lower() in {".md", ".json", ".txt", ".png", ".jpg", ".jpeg"}, "unsupported evidence type")
                data = src.read_bytes()
                name = f"evidence/evidence-{len(files)+1:03d}{src.suffix.lower()}"
                files[ref] = (name, data)
            if src != journal.resolve():
                name = files[ref][0]
            original=raw_assertions.get((cid,aid),(None,None))[1]
            linked_ids=list(dict.fromkeys([*(original.get("observation_ids",[]) if original and e["status"]=="IGNORE" else []),*e.get("observation_ids",[])]))
            linked = [{"id": oid, "journal_line": observations[oid][0], "action": observations[oid][1]["action"],
                       "operation_id": observations[oid][1].get("operation_id"), "elapsed_ms": observations[oid][1]["elapsed_ms"],
                       "receipt": observations[oid][1]["receipt"], "scope": observations[oid][1].get("scope")} for oid in linked_ids]
            checkpoints.append({"assertion_id": aid, "status": e["status"], "original_status": raw_assertions.get((cid,aid),(None,{"status":"UNCONFIRMED"}))[1]["status"], "original_journal_line": raw_assertions.get((cid,aid),(None,None))[0], "user_disposition": d.get("assertion_dispositions",{}).get(aid), "reason": e.get("reason"), "journal_line": n, "at": e["at"], "evidence": name, "observations": linked})
            if name not in refs:
                refs.append(name)
        require(set(d.get("assertions", [])) <= {x["assertion_id"] for x in checkpoints}, "unknown assertion reference")
        for c in checkpoints:
            if c["assertion_id"]!="case-final" and c["original_status"]=="FAIL":
                original=raw_assertions[cid,c["assertion_id"]][1]
                require(bool(original.get("observation_ids")), "missing failure runtime evidence")

        rows.append({"case_id": cid, "revision": revisions[cid], **design, "actual_status": raw_actual, "disposition": disposition, "scope_limited": bool(ignored), "ignored_assertions": ignored,
                     "disposition_reason": d.get("disposition_reason"), "actions": d["actions"], "observed": d["observed"], "scope": d["scope"],
                     "checkpoints": checkpoints, "evidence": refs})
    # Evidence hashes prove archived bytes, not truth of AI-entered conclusions.
    evidence_index = [{"path": name, "sha256": sha(data), "source": ref} for ref,(name,data) in files.items()]
    result = {"schema_version": 1, "requirement": m["requirement"], "case_version": version, "archive_version": archive_version,
              "baseline": source, "journal_sha256": sha(raw), "journal_path": "evidence/events.jsonl",
              "journal_version": journal_version, "runtime_observation_count": len(observations), "unresolved_skipped_operations": sorted(skipped),
              "execution_plan": plan, "evidence_quality": "SCOPED_RUNTIME_RECEIPTS", "execution_environment": "DECLARED_" + ("SYNTHETIC" if details.get("evidence_quality")=="SYNTHETIC_TEST_ONLY" else "UNVERIFIED"), "token_usage": details.get("token_usage", "NOT_MEASURABLE"),
              "limitations": details.get("limitations", []), "actual_summary": dict(Counter(r["actual_status"] for r in rows)),
              "disposition_summary": dict(Counter(r["disposition"] for r in rows)), "cases": rows, "evidence": evidence_index}
    report = [f"# UI 执行报告｜{m['requirement']['id']}", "", f"用例版本：{version}；执行归档：{archive_version}",
              f"实际结果：{result['actual_summary']}；最终处置：{result['disposition_summary']}", "",
              "证据级别："+result["evidence_quality"],
              f"任务日志版本：{journal_version}；现场回执总数：{len(observations)}；已对账但无法确认的操作：{len(skipped)}",
              *["- 无法确认的操作（不得重放或当作通过）："+oid for oid in sorted(skipped)],
              "", *["- "+x for x in result["limitations"]], "",
              "## 用例汇总", "", "| 用例 | 标题 | 实际 | 最终 |", "|---|---|---|---|"]
    for idx,r in enumerate(rows,1):
        report.append(f"| [TC{idx:02d}](#tc{idx:02d}) | {r['title']} | {r['actual_status']} | {r['disposition']}{'（限定范围）' if r['scope_limited'] else ''} |")
    for idx,r in sorted(enumerate(rows,1),key=lambda t:t[1]["actual_status"]=="PASS"):
        report += ["", f"## TC{idx:02d}", r["case_id"]+" / revision "+r["revision"], "",
                   f"**{r['title']} — 实际 {r['actual_status']} / 最终 {r['disposition']}**", "",
                   "<details>" if r["actual_status"]=="PASS" else "", "<summary>展开核对步骤及证据</summary>" if r["actual_status"]=="PASS" else "", "",
                   "### 正式步骤与独立预期", "", r["design"], "", "### 实际执行与回读", "", "- 执行动作："+r["actions"],
                   "- 实际观察："+r["observed"], "- 实测范围："+r["scope"]]
        if r["disposition_reason"]:
            report.append("- 人工处置："+r["disposition_reason"])
        for c in r["checkpoints"]:
            if c["status"]=="IGNORE":
                report.append(f"- {c['assertion_id']} 原始 {c['original_status']}（原记录第 {c['original_journal_line']} 行），用户处置 IGNORE：{c['user_disposition']}")
            report.append(f"- {c['assertion_id']}：{c['status']} / {c['reason']}；[证据]({c['evidence']})；[原记录](evidence/events.jsonl) 第 {c['journal_line']} 行（{c['at']}）")
            for o in c["observations"]:
                report.append(f"  - 现场回执 {o['id']} / {o['operation_id'] or 'read-only'} / {o['action']} / {o['elapsed_ms']} ms；[原记录](evidence/events.jsonl) 第 {o['journal_line']} 行："+json.dumps(o["receipt"],ensure_ascii=False,separators=(",",":")))
        if r["actual_status"]=="PASS":
            report += ["", "</details>"]
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix=".ui-stage-", dir=target.parent))
    try:
        (tmp/"evidence").mkdir()
        for name,data in files.values():
            (tmp/name).write_bytes(data)
        (tmp/"evidence/events.jsonl").write_bytes(raw)
        (tmp/"ui-execution.json").write_text(json.dumps(result,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
        (tmp/"ui-test-report.md").write_text("\n".join(report)+"\n",encoding="utf-8")
        require(not target.exists(), "archive version already exists")
        require(not (journal.parent/"owner.lock").exists() and not (journal.parent/"owner.lock.guard").exists() and sha(journal.read_bytes())==sha(raw), "journal changed during archive")
        tmp.rename(target)
    finally:
        if tmp.exists():
            shutil.rmtree(tmp)
    return result
def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--project",type=Path,default=Path.cwd())
    p.add_argument("--requirement",type=Path,required=True)
    p.add_argument("--case-version",required=True)
    p.add_argument("--archive-version",required=True)
    p.add_argument("--journal",type=Path,required=True)
    p.add_argument("--details",type=Path,required=True)
    args=p.parse_args()
    r=archive(args.project,args.requirement,args.case_version,args.archive_version,args.journal,load(args.details))
    print(json.dumps({"actual":r["actual_summary"],"disposition":r["disposition_summary"]},ensure_ascii=False))
if __name__=="__main__":
    main()
