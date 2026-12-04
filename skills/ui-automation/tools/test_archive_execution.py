import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from archive_execution import archive

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

class ArchiveTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.p=Path(self.tmp.name)
        self.r=self.p/"output"/"module"/"1-test"
        self.v="20261203-v1"
        b=self.r/"testcases"/self.v
        b.mkdir(parents=True)
        self.md=b/"testcases.md"
        self.md.write_text("### Case A\n<!-- qa_case_id: QA-1-a -->\n1. **操作**: click\n   - **预期**: opens\n\n### Case B\n<!-- qa_case_id: QA-1-b -->\n1. check\n",encoding="utf-8")
        oracle=b/"oracle.json";oracle.write_text("{}",encoding="utf-8")
        self.manifest=self.r/"versions"/self.v/"manifest.json"
        self.manifest.parent.mkdir(parents=True)
        self.manifest.write_text(json.dumps({"version_id":self.v,"requirement":{"id":"1"},"case_count":2,
            "case_snapshot":[{"case_id":c,"revision":1} for c in ("QA-1-a","QA-1-b")],
            "artifacts":[{"category":"testcases","role":role,"path":f.relative_to(self.r).as_posix(),"sha256":digest(f)} for role,f in [("markdown",self.md),("oracle",oracle)]]}),encoding="utf-8")
        work=self.p/".qa-work"/"ui-execution"/"task";work.mkdir(parents=True)
        (work/"reviewed-evidence").mkdir()
        self.evidence=work/"reviewed-evidence"/"observations.md";self.evidence.write_text("reviewed test evidence",encoding="utf-8")
        self.j=work/"events.jsonl"
        self.events=[{"type":"case","case_id":c,"revision":"1","assertion_id":"case-final","status":s,"reason":"OBSERVED","at":"2026-12-03T01:00:00Z","evidence_ref":".qa-work/ui-execution/task/reviewed-evidence/observations.md"} for c,s in [("QA-1-a","PASS"),("QA-1-b","FAIL")]]
        self.d={"requirement_id":"1","case_version":self.v,"evidence_reviewed":True,"evidence_quality":"SYNTHETIC_TEST_ONLY","cases":{
            c:{"actions":"click","observed":"observed state","scope":"synthetic"} for c in ("QA-1-a","QA-1-b")}}
        self.d["cases"]["QA-1-b"].update(disposition="IGNORE",disposition_reason="user confirmed")
        self.runtime_events()
    def write_events(self):
        self.j.write_text("".join(json.dumps(x)+"\n" for x in self.events),encoding="utf-8")
        self.d["journal_sha256"]=digest(self.j)
    def run_archive(self):
        return archive(self.p,self.r,self.v,self.v,self.j,self.d)
    def test_preserve_actual_and_disposition_and_evidence(self):
        before=digest(self.manifest)
        result=self.run_archive()
        target=self.r/"ui-execution"/self.v
        self.assertEqual(result["actual_summary"],{"PASS":1,"FAIL":1})
        self.assertEqual(result["disposition_summary"],{"PASS":1,"IGNORE":1})
        self.assertEqual(len(result["evidence"]),1)
        self.evidence.unlink()
        e=result["evidence"][0]
        self.assertEqual(e["path"],"evidence/evidence-001.md")
        self.assertEqual(e["source"],".qa-work/ui-execution/task/reviewed-evidence/observations.md")
        self.assertTrue(all(c["evidence"]==[e["path"]] for c in result["cases"]))
        self.assertEqual(digest(target/e["path"]),e["sha256"])
        self.assertEqual(digest(target/result["journal_path"]),result["journal_sha256"])
        self.assertEqual(before,digest(self.manifest))
        self.assertIn("实际 FAIL / 最终 IGNORE",(target/"ui-test-report.md").read_text(encoding="utf-8"))
        with self.assertRaises(ValueError): self.run_archive()
    def test_modified_baseline(self):
        self.md.write_text("changed")
        with self.assertRaisesRegex(ValueError,"SHA mismatch"): self.run_archive()
    def test_missing_evidence(self):
        self.evidence.unlink()
        with self.assertRaisesRegex(ValueError,"missing or unsafe"): self.run_archive()
        self.assertFalse((self.r/"ui-execution").exists())
    def test_missing_case(self):
        self.events.pop();self.write_events()
        with self.assertRaisesRegex(ValueError,"missing final"): self.run_archive()
    def test_pending_case(self):
        self.events[-1]["status"]="PENDING";self.write_events()
        with self.assertRaisesRegex(ValueError,"pending case"): self.run_archive()
    def test_wrong_revision(self):
        self.events[-2]["revision"]="2";self.write_events()
        with self.assertRaisesRegex(ValueError,"revision mismatch"): self.run_archive()
    def test_unauthorized_pass_override(self):
        self.d["cases"]["QA-1-b"]["disposition"]="PASS"
        with self.assertRaisesRegex(ValueError,"invalid disposition"): self.run_archive()
    def test_unknown_operation(self):
        self.events.insert(-2,{"type":"intent","id":"op"});self.write_events()
        with self.assertRaisesRegex(ValueError,"unresolved operation"): self.run_archive()
    def test_latest_checkpoint_wins(self):
        self.events.insert(-2,{**self.events[-2],"status":"BLOCKED"});self.write_events()
        self.assertEqual(self.run_archive()["actual_summary"],{"PASS":1,"FAIL":1})
    def test_unreviewed_evidence(self):
        self.d["evidence_reviewed"]=False
        with self.assertRaisesRegex(ValueError,"review required"): self.run_archive()
    def test_live_owner(self):
        (self.j.parent/"owner.lock").touch()
        with self.assertRaisesRegex(ValueError,"still owned"): self.run_archive()
    def test_journal_sha_mismatch(self):
        self.d["journal_sha256"]="bad"
        with self.assertRaisesRegex(ValueError,"journal SHA mismatch"): self.run_archive()

    def runtime_events(self):
        if self.events[0].get("type")=="journal-version":
            return
        finals=self.events
        plan={"manifest_sha256":digest(self.manifest),"case_version":self.v,"cases":[
            {"case_id":c,"revision":"1","assertions":["a1"]} for c in ("QA-1-a","QA-1-b")]}
        self.events=[{"type":"journal-version","version":2},{"type":"execution-plan","plan":plan},
            {"type":"intent","id":"op-1"},{"type":"receipt","id":"op-1","state":"RECORDED"}]
        for i,e in enumerate(finals,1):
            oid=f"obs-{i}"
            receipt={"status":"READY" if i==1 else "BLOCKED","reason":"ASSERTION_MATCHED" if i==1 else "ASSERTION_MISMATCH","interaction":{"matches":i==1,"actions":0}}
            self.events.append({"type":"observation","id":oid,"action":"interact","result_source":"scoped-dom-assert","elapsed_ms":12,
                "scope":{"case_id":e["case_id"],"revision":"1","assertion_id":"a1","role":"result",
                         "expected_receipt":{"interaction":{"matches":True}}},
                "receipt":receipt})
            self.events.append({**e,"assertion_id":"a1","observation_ids":[oid]})
        self.events+=finals
        self.write_events()
    def observation(self,n=1):
        return next(e for e in self.events if e.get("id")==f"obs-{n}")

    def assertion(self,cid="QA-1-a"):

        return next(e for e in self.events if e.get("case_id")==cid and e.get("assertion_id")=="a1")
    def plan(self,cid="QA-1-a"):
        return next(c for c in self.events[1]["plan"]["cases"] if c["case_id"]==cid)
    def extra(self, status, aid="color", cid="QA-1-a"):
        self.plan(cid)["assertions"].append(aid)
        e={**self.assertion(cid),"assertion_id":aid,"status":status,"observation_ids":[]}
        self.events.insert(-2,e)
        return e
    def test_runtime_observation_roundtrip_no_duplicate_journal(self):
        self.runtime_events()
        for e in self.events:
            if e["type"]=="case":e["evidence_ref"]=".qa-work/ui-execution/task/events.jsonl"
        self.write_events()
        result=self.run_archive()
        self.assertEqual(result["journal_version"],2)
        self.assertEqual(result["runtime_observation_count"],2)
        self.assertEqual(result["evidence"],[])
        target=self.r/"ui-execution"/self.v
        self.assertEqual([p.name for p in (target/"evidence").iterdir()],["events.jsonl"])
        obs=result["cases"][0]["checkpoints"][0]["observations"][0]
        self.assertEqual(obs["journal_line"],5)
        self.assertIsNone(obs["operation_id"])
        self.assertTrue(obs["receipt"]["interaction"]["matches"])
        self.assertIn("obs-1",(target/"ui-test-report.md").read_text(encoding="utf-8"))
    def test_v2_missing_runtime_evidence_rejected(self):
        self.runtime_events()
        self.assertion()["observation_ids"]=[]
        self.write_events()
        with self.assertRaisesRegex(ValueError,"missing independent result evidence"): self.run_archive()
    def test_checkpoint_cannot_reference_missing_or_future_observation(self):
        self.runtime_events()
        self.assertion()["observation_ids"]=["obs-99"]
        self.write_events()
        with self.assertRaisesRegex(ValueError,"checkpoint observation missing"): self.run_archive()
    def test_explicit_unresolved_skip_remains_visible_without_blocking_other_cases(self):
        self.events[-2:-2]=[{"type":"intent","id":"op-skip"},{"type":"reconcile","id":"op-skip","outcome":"UNRESOLVED_SKIP"}]
        self.events[-1]["status"]="BLOCKED"
        self.assertion("QA-1-b")["status"]="BLOCKED"
        self.write_events()
        result=self.run_archive()
        self.assertEqual(result["unresolved_skipped_operations"],["op-skip"])
        self.assertEqual(result["actual_summary"],{"PASS":1,"BLOCKED":1})

    def test_v2_omitted_failure_cannot_be_hidden_under_pass(self):
        self.runtime_events()
        self.extra("FAIL")
        self.write_events()
        with self.assertRaisesRegex(ValueError,"unresolved assertion conflicts"):
            self.run_archive()
    def test_v2_adverse_assertion_remains_visible_for_failed_case(self):
        self.runtime_events()
        self.extra("BLOCKED","click","QA-1-b")
        self.write_events()
        r=self.run_archive()
        self.assertIn("click",[x["assertion_id"] for x in r["cases"][1]["checkpoints"]])
    def test_v2_explicit_ignored_assertion_is_visible(self):
        self.runtime_events()
        self.extra("IGNORE")["reason"]="USER_EXCLUDED"
        self.d["cases"]["QA-1-a"]["assertion_dispositions"]={"color":"user excluded"}
        self.write_events()
        r=self.run_archive()
        self.assertIn("IGNORE",[x["status"] for x in r["cases"][0]["checkpoints"]])

    def test_click_only_rejected(self):
        self.observation()["scope"].update(role="action")
        self.observation()["scope"].pop("expected_receipt")
        self.write_events()
        with self.assertRaisesRegex(ValueError,"missing independent result evidence"): self.run_archive()
    def test_failed_or_mismatched_receipt_rejected(self):
        for receipt in ({"status":"BLOCKED","reason":"ASSERTION_MISMATCH"},{"status":"READY","interaction":{"checked":False}},
                        {"status":"READY","interaction":{"checked":True,"matches":False}}):
            self.observation()["receipt"]=receipt;self.write_events()
            with self.assertRaisesRegex(ValueError,"result evidence must be a scoped DOM assertion|result receipt does not support PASS"): self.run_archive()
    def test_cross_case_rejected(self):
        obs=self.observation(2);self.events.remove(obs);self.events.insert(4,obs)
        self.assertion()["observation_ids"]=["obs-2"];self.write_events()
        with self.assertRaisesRegex(ValueError,"observation scope mismatch"): self.run_archive()
    def test_omitted_planned_assertion_rejected(self):
        self.plan()["assertions"].append("missing");self.write_events()
        with self.assertRaisesRegex(ValueError,"missing frozen assertion"): self.run_archive()
    def test_hidden_pass_without_evidence_rejected(self):
        self.extra("PASS");self.write_events()
        with self.assertRaisesRegex(ValueError,"missing independent result evidence"): self.run_archive()
    def test_skipped_action_cannot_support_pass(self):
        self.observation()["operation_id"]="op-1"
        self.events.insert(-2,{"type":"reconcile","id":"op-1","outcome":"UNRESOLVED_SKIP"})
        self.write_events()
        with self.assertRaisesRegex(ValueError,"unconfirmed result operation"): self.run_archive()
    def test_legacy_new_publish_rejected(self):
        self.events.pop(1);self.write_events()
        with self.assertRaisesRegex(ValueError,"legacy journal is read-only"): self.run_archive()
    def test_wrong_frozen_baseline_rejected(self):
        self.events[1]["plan"]["manifest_sha256"]="0"*64;self.write_events()
        with self.assertRaisesRegex(ValueError,"frozen baseline mismatch"): self.run_archive()
    def test_failure_then_user_exclusion_retains_raw_status(self):
        e=self.extra("FAIL","color")
        obs={"type":"observation","id":"obs-3","action":"interact","elapsed_ms":1,"receipt":{"status":"BLOCKED","reason":"ASSERTION_MISMATCH"},
             "scope":{"role":"result","case_id":"QA-1-a","revision":"1","assertion_id":"color","expected_receipt":{"interaction":{"matches":True}}}}
        self.events.insert(-3,obs);e["observation_ids"]=["obs-3"]
        self.events.insert(-2,{**e,"status":"IGNORE","reason":"USER_EXCLUDED"})
        self.d["cases"]["QA-1-a"]["assertion_dispositions"]={"color":"user excluded color only"}
        self.write_events()
        r=self.run_archive()["cases"][0]
        self.assertEqual((r["actual_status"],r["disposition"],r["scope_limited"]),("FAIL","PASS",True))
        color=next(c for c in r["checkpoints"] if c["assertion_id"]=="color")
        self.assertEqual((color["original_status"],color["status"]),("FAIL","IGNORE"))
    def test_read_only_and_shared_precondition(self):
        obs=self.observation();obs["receipt"]["interaction"]["actions"]=0
        shared={"type":"observation","id":"obs-3","action":"navigate","elapsed_ms":1,"scope":{"role":"shared"},"receipt":{"status":"READY"}}
        self.events.insert(4,shared)
        self.assertion()["observation_ids"]=["obs-3","obs-1"]
        self.assertion("QA-1-b")["observation_ids"].append("obs-3")
        self.write_events()
        self.assertEqual(self.run_archive()["disposition_summary"],{"PASS":1,"IGNORE":1})
    def test_action_count_only_cannot_prove_pass(self):
        self.observation()["scope"]["expected_receipt"]={"interaction":{"actions":1}}
        self.write_events()
        with self.assertRaisesRegex(ValueError,"unsupported result expectation|result evidence must be a scoped DOM assertion|result receipt does not support PASS"): self.run_archive()
    def test_control_probe_locator_hit_cannot_support_pass(self):
        self.runtime_events()
        obs=self.observation()
        obs["action"]="control-probe"
        obs["result_source"]="scoped-dom-assert"
        obs["receipt"]={"status":"READY","hits":[{"count":1}]}
        obs["scope"]["expected_receipt"]={"hits":[{"count":1}]}
        self.write_events()
        with self.assertRaisesRegex(ValueError,"unsupported result expectation"):
            self.run_archive()
    def test_scoped_canvas_selection_state_is_valid_result_evidence(self):
        self.runtime_events()
        self.plan()["assertions"].append("selection")
        oid="obs-3"
        obs={"type":"observation","id":oid,"action":"canvas-probe","result_source":"scoped-canvas-selection","command_sha256":"f"*64,"elapsed_ms":10,
             "scope":{"role":"result","case_id":"QA-1-a","revision":"1","assertion_id":"selection",
                     "expected_receipt":{"canvas":{"selection":{"count":0,"rowCount":2,"all":False}}}},
             "receipt":{"status":"READY","reason":"SELECTION_STATE_OBSERVED","canvas":{"actions":0,"selection":{"count":0,"rowCount":2,"all":False}}}}
        self.events.insert(-2,obs)
        checkpoint={**self.assertion(),"assertion_id":"selection","status":"PASS","observation_ids":[oid]}
        self.events.insert(-2,checkpoint)
        self.write_events()
        result=self.run_archive()
        self.assertEqual(result["actual_summary"],{"PASS":1,"FAIL":1})
        row=next(c for c in result["cases"][0]["checkpoints"] if c["assertion_id"]=="selection")
        self.assertEqual(row["observations"][0]["id"],oid)

    def test_v2_intent_requires_stable_action_scope(self):
        self.runtime_events()
        self.events.insert(2,{"type":"intent","id":"bad-scope","action_hash":"a"*64,"action_hash_version":2,
                             "action_scope":"not-shared","scope":{"role":"shared"}})
        self.write_events()
        with self.assertRaisesRegex(ValueError,"invalid action scope"):
            self.run_archive()

    def test_unresolved_shared_action_hash_replay_rejected(self):
        self.runtime_events()
        h="a"*64
        self.events[2:2]=[
            {"type":"intent","id":"shared-old","action_hash":h,"action_hash_version":2,"action_scope":"shared","scope":{"role":"shared"}},
            {"type":"reconcile","id":"shared-old","outcome":"UNRESOLVED_SKIP"},
            {"type":"intent","id":"shared-replay","action_hash":h,"action_hash_version":2,"action_scope":"shared","scope":{"role":"shared"}},
        ]
        self.write_events()
        with self.assertRaisesRegex(ValueError,"unresolved action replay"):
            self.run_archive()

    def test_relabelled_notice_or_canvas_action_cannot_support_pass(self):
        obs=self.observation()
        for action,source,expected,receipt in [
            ("interact","scoped-dom-assert",{"interaction":{"matches":True}},
             {"status":"READY","reason":"NOTICE_CONFIRMED","interaction":{"matches":True,"actions":1,"noticeSeen":True}}),
            ("interact","scoped-dom-assert",{"interaction":{"matches":True}},
             {"status":"READY","reason":"ASSERTION_MATCHED","interaction":{"matches":True,"actions":1}}),
            ("canvas-probe","scoped-canvas-selection",{"canvas":{"selection":{"count":1}}},
             {"status":"READY","reason":"SELECTION_STATE_OBSERVED","canvas":{"actions":1,"selection":{"count":1}}}),
        ]:
            obs.update(action=action,result_source=source,receipt=receipt,operation_id="op-1")
            obs["scope"]["expected_receipt"]=expected
            self.write_events()
            with self.assertRaisesRegex(ValueError,"scoped DOM assertion|read-only"): self.run_archive()
            obs.pop("operation_id")
            self.write_events()
            with self.assertRaisesRegex(ValueError,"scoped DOM assertion|read-only"): self.run_archive()
        obs.update(action="interact",result_source="scoped-dom-assert",operation_id="op-1",
                   receipt={"status":"READY","reason":"ASSERTION_MATCHED","interaction":{"matches":True,"actions":0}})
        obs["scope"]["expected_receipt"]={"interaction":{"matches":True}}
        self.write_events()
        with self.assertRaisesRegex(ValueError,"read-only"): self.run_archive()

    def test_valid_options_receipt(self):
        self.observation()["receipt"]={"status":"READY","reason":"OPTION_STATES_CONFIRMED","interaction":{"matches":True,"actions":0,"count":2,"matchedCount":2}}
        self.write_events()
        self.assertEqual(self.run_archive()["actual_summary"],{"PASS":1,"FAIL":1})

    def test_unknown_version_and_out_of_plan_scope_rejected(self):
        intent={"type":"intent","id":"bad","action_hash":"a"*64,"action_hash_version":4,
                "action_scope":"shared","scope":{"role":"shared"}}
        for change,error in [
            ({"action_hash_version":42},"unknown action hash version"),
            ({"action_scope":"X:1:a1","scope":{"role":"action","case_id":"X","revision":"1","assertion_id":"a1"}},"invalid action scope"),
        ]:
            self.events.insert(2,{**intent,**change})
            self.write_events()
            with self.assertRaisesRegex(ValueError,error):self.run_archive()
            self.events.pop(2)
        self.events.insert(2,{k:v for k,v in intent.items() if k not in ("scope","action_scope")})
        self.write_events()
        with self.assertRaisesRegex(ValueError,"action scope required"):self.run_archive()

    def test_legacy_unresolved_blocks_later_writes_and_new_version_allows_independent(self):
        base=list(self.events)
        new={"type":"intent","id":"new","action_hash":"b"*64,"action_hash_version":4,"action_scope":"shared","scope":{"role":"shared"}}
        old={"type":"intent","id":"old","action_hash":"a"*64,"action_hash_version":2,"action_scope":"shared","scope":{"role":"shared"}}
        for previous in ({"type":"intent","id":"old"},old,{**old,"action_hash_version":3}):
            self.events=base[:-2]+[previous,{"type":"reconcile","id":"old","outcome":"UNRESOLVED_SKIP"},new,{"type":"receipt","id":"new","state":"RECORDED"}]+base[-2:]
            self.write_events()
            with self.assertRaisesRegex(ValueError,"unresolved action replay"):self.run_archive()
        self.events=base[:-2]+[{**old,"action_hash_version":4},{"type":"reconcile","id":"old","outcome":"UNRESOLVED_SKIP"},new,{"type":"receipt","id":"new","state":"RECORDED"}]+base[-2:]
        self.write_events()
        self.assertEqual(self.run_archive()["unresolved_skipped_operations"],["old"])

    def test_unrelated_evidence_source_rejected(self):
        other=self.p/"config.json";other.write_text("synthetic secret")
        for e in self.events:
            if e["type"]=="case":e["evidence_ref"]="config.json"
        self.write_events()
        with self.assertRaisesRegex(ValueError,"evidence outside current task"):self.run_archive()
    def test_final_failed_observation_cannot_replace_passed_assertion(self):
        self.events[-2]["observation_ids"]=["obs-2"]
        self.write_events()
        with self.assertRaisesRegex(ValueError,"observation scope mismatch|case-final references"):self.run_archive()

    def test_ignored_failure_does_not_hide_remaining_blocked_assertion(self):
        e=self.extra("FAIL","color")
        obs={"type":"observation","id":"obs-3","action":"interact","elapsed_ms":1,"receipt":{"status":"BLOCKED","reason":"ASSERTION_MISMATCH"},
             "scope":{"role":"result","case_id":"QA-1-a","revision":"1","assertion_id":"color","expected_receipt":{"interaction":{"matches":True}}}}
        self.events.insert(-3,obs);e["observation_ids"]=["obs-3"]
        self.events.insert(-2,{**e,"status":"IGNORE","reason":"USER_EXCLUDED"})
        self.d["cases"]["QA-1-a"]["assertion_dispositions"]={"color":"user excluded color only"}
        self.extra("BLOCKED","history")
        self.events[-2]["status"]="BLOCKED";self.write_events()
        r=self.run_archive()["cases"][0]
        self.assertEqual((r["actual_status"],r["disposition"]),("FAIL","BLOCKED"))
        color=next(c for c in r["checkpoints"] if c["assertion_id"]=="color")
        self.assertEqual(color["observations"][0]["id"],"obs-3")

if __name__=="__main__":
    unittest.main()
