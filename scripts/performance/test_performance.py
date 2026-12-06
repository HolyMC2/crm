"""Small synthetic contract tests; never performance or native CRM evidence.

Actual local HTTP/SQL boundary behavior using synthetic unit fixtures only.

Pure fixture planning/guard tests. These do not exercise native controllers.
"""

import contextlib
import copy
import hashlib
import io
import json
import os
import sqlite3
import tempfile
import threading
import unittest
from collections import Counter
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from contract import (
	BUNDLES,
	PROFILE_PAIRS,
	ContractError,
	checksum,
	matches,
	validate_attestation,
	validate_bindings,
	validate_manifest,
)
from run import Client, execute
from seed_native import (
	COMPANY_RIGHTS,
	REQUIRED_APPS,
	Seed,
	atomic_json,
	company_read_rule,
	private_file,
	provision_guard,
	resume_name,
	verify_fields,
	verify_preflight,
)
from seed_plan import (
	ACTORS,
	PROFILES,
	SIZES,
	STAGES,
	activity_schedule,
	deal_recipe,
	expected_visible,
	label,
	repair_parent,
)
from sql_probe import SQLProbe
from validate import nearest_rank, summarize


def fixture():
	"""Fictional manifests for pure validator tests, not runnable acceptance data."""
	manifest = {
		"version": 1,
		"run_id": "contract_test",
		"environment": {
			"site": "crm-perf-123456789abc.localhost",
			"base_url": "http://127.0.0.1:18080",
			"hardware_digest": "a" * 64,
			"network_digest": "b" * 64,
			"image": "ghcr.io/holymc2/doco-bench@sha256:" + "c" * 64,
			"attestation_digest": "d" * 64,
			"concurrency": 1,
			"timeout_seconds": 3,
			"max_seconds": 3600,
			"warmups": 5,
			"samples": 100,
		},
		"sources": {
			app: {"commit": "e" * 40, "tree_digest": "f" * 64}
			for app in (
				"crm",
				"frappe",
				"muelle",
				"taller",
				"doco",
				"erpnext",
				"frappe_whatsapp",
				"doco_meta_catalog",
				"doco_marketing",
				"posawesome",
				"mercadopago_connector",
			)
		},
		"seed": {
			"deals": 10_000,
			"activities": 50_000,
			"conversations": 1000,
			"messages": 20_000,
			"intents": 2000,
			"repair_orders": 500,
			"manifest_digest": "1" * 64,
			"scope_digest": "2" * 64,
			"controller_valid": True,
			"hot_history": 5000,
		},
		"roles": {},
		"scenarios": {},
	}
	bindings = {"actors": {}, "scenarios": {}}
	for profile, pairs in PROFILE_PAIRS.items():
		manifest["roles"][profile] = {"profile": profile, "scope_digest": "3" * 64}
		bindings["actors"][profile] = {
			"user": profile + "@example.invalid",
			"session_env": "CRM_PERF_" + profile.upper() + "_SID",
			"csrf_env": "CRM_PERF_" + profile.upper() + "_CSRF",
		}
		bundles = {"deals_queue", "deal_detail"}
		for prefix in pairs - {"deals", "deal"}:
			bundles.update({prefix + "_queue", prefix + "_detail"})
		for bundle, cohort in [(bundle, "ordinary") for bundle in sorted(bundles)] + [
			("deal_detail", "hot_history")
		]:
			alias = profile + "_" + bundle + ("_hot" if cohort != "ordinary" else "")
			cases = []
			for index in range(10):
				case = []
				for method in BUNDLES[bundle]:
					params = (
						{"doctype": "CRM Deal", "fields": ["name"], "limit_page_length": 50}
						if method == "frappe.client.get_list"
						else {"doctype": "CRM Deal", "name": f"fixture-{index}"}
						if method in {"frappe.client.get", "crm.api.activities.get_activities"}
						else {}
					)
					case.append(
						{"params": params, "checks": [{"path": ["message"], "digest": checksum(index)}]}
					)
				cases.append(case)
			manifest["scenarios"][alias] = {
				"role": profile,
				"bundle": bundle,
				"cohort": cohort,
				"case_count": len(cases),
				"cases_digest": checksum(cases),
			}
			bindings["scenarios"][alias] = cases
	attestation = {
		"site": manifest["environment"]["site"],
		"created_at": datetime.now(timezone.utc).isoformat(),
		"disposable": True,
		"outbound_disabled": True,
		"scheduler_disabled": True,
		"workers_disabled": True,
		"sources_digest": checksum(manifest["sources"]),
		"seed_manifest_digest": manifest["seed"]["manifest_digest"],
		"scope_digest": manifest["seed"]["scope_digest"],
		**{k: manifest["environment"][k] for k in ("base_url", "hardware_digest", "network_digest", "image")},
	}
	manifest["environment"]["attestation_digest"] = checksum(attestation)
	return manifest, bindings, attestation


def observations(manifest):
	step = {"status": 200, "elapsed_ms": 0.1, "bytes": 50, "error": None, "matched": True}
	rows = [{"kind": "auth", "role": role, **step} for role in manifest["roles"]]
	for alias, scenario in manifest["scenarios"].items():
		for phase, count in (("warmup", 5), ("warm", 100)):
			for index in range(count):
				rows.append(
					{
						"kind": "sample",
						"scenario": alias,
						"phase": phase,
						"index": index,
						"case_index": index % scenario["case_count"],
						"elapsed_ms": index + 1,
						"ok": True,
						"steps": [dict(step) for _ in BUNDLES[scenario["bundle"]]],
					}
				)
	for row in rows:
		row["manifest_digest"] = checksum(manifest)
	completion = {
		"manifest_digest": checksum(manifest),
		"complete": True,
		"http_errors": False,
		"sql_coverage": False,
		"browser_coverage": False,
	}
	return rows, completion


class ContractTests(unittest.TestCase):
	def test_nearest_rank_is_not_interpolation(self):
		self.assertEqual(nearest_rank(list(range(1, 101))), 95)
		self.assertEqual(nearest_rank([7, 100, 1]), 100)
		self.assertEqual(nearest_rank([4]), 4)
		for values in ([], [float("nan")], [float("inf")], [-1]):
			with self.assertRaises(ContractError):
				nearest_rank(values)

	def test_roles_dataset_site_and_bundle_are_mandatory(self):
		manifest, bindings, attestation = fixture()
		validate_manifest(manifest)
		validate_bindings(bindings, manifest)
		validate_attestation(attestation, manifest)
		mutations = [
			lambda m: m["environment"].update(site="production.example.com"),
			lambda m: m["environment"].update(base_url="http://127.0.0.1.evil.invalid:80"),
			lambda m: m["environment"].update(base_url="http://secret@127.0.0.1:80"),
			lambda m: m["environment"].update(samples=99),
			lambda m: m["seed"].update(activities=49_999),
			lambda m: m["roles"].pop("counter"),
			lambda m: m["scenarios"].pop("seller_deal_detail"),
			lambda m: m["scenarios"].pop("seller_deal_detail_hot"),
			lambda m: m["scenarios"]["seller_deal_detail"].update(bundle="create_order"),
		]
		for mutate in mutations:
			with self.subTest(mutate=mutate):
				bad = copy.deepcopy(manifest)
				mutate(bad)
				with self.assertRaises(ContractError):
					validate_manifest(bad)

	def test_attestation_rejects_future_stale_source_and_mutation(self):
		manifest, _, attestation = fixture()
		for change in (
			{"created_at": (datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat()},
			{"created_at": (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()},
			{"outbound_disabled": False},
			{"sources_digest": "0" * 64},
		):
			bad = {**attestation, **change}
			manifest["environment"]["attestation_digest"] = checksum(bad)
			with self.assertRaises(ContractError):
				validate_attestation(bad, manifest)

	def test_activity_bundle_requires_the_spa_parent_type(self):
		for doctype in (None, "CRM Lead", "Sales Order"):
			with self.subTest(doctype=doctype):
				manifest, bindings, _ = fixture()
				cases = bindings["scenarios"]["seller_deal_detail"]
				cases[0][1]["params"]["doctype"] = doctype
				manifest["scenarios"]["seller_deal_detail"]["cases_digest"] = checksum(cases)
				with self.assertRaisesRegex(ContractError, "invalid_doctype"):
					validate_bindings(bindings, manifest)

	def test_bindings_cannot_change_fixture_checks_method_scope_or_page_bound(self):
		for key, value in (
			("ignore_permissions", True),
			("limit_page_length", 100_000),
			("fields", ["sleep(10)"]),
		):
			manifest, bindings, _ = fixture()
			cases = bindings["scenarios"]["seller_deals_queue"]
			cases[0][0]["params"][key] = value
			manifest["scenarios"]["seller_deals_queue"]["cases_digest"] = checksum(cases)
			with self.assertRaises(ContractError):
				validate_bindings(bindings, manifest)
		manifest, bindings, _ = fixture()
		bindings["scenarios"]["seller_deal_detail"][0][0]["checks"] = []
		with self.assertRaises(ContractError):
			validate_bindings(bindings, manifest)
		manifest, bindings, _ = fixture()
		bindings["actors"]["counter"]["user"] = bindings["actors"]["seller"]["user"]
		with self.assertRaisesRegex(ContractError, "duplicate_actor"):
			validate_bindings(bindings, manifest)

	def test_failures_are_kept_in_percentiles_and_block_http_pass(self):
		manifest, _, _ = fixture()
		rows, complete = observations(manifest)
		failed = [r for r in rows if r.get("scenario") == "seller_deal_detail" and r["phase"] == "warm"][-6:]
		for row in failed:
			row.update(ok=False, elapsed_ms=30_000)
			row["steps"][0].update(status=0, error="timeout", matched=False, elapsed_ms=29_999)
		complete["http_errors"] = True
		result = summarize(manifest, rows, complete)
		self.assertEqual(result["scenarios"]["seller_deal_detail"]["failed"], 6)
		self.assertEqual(result["scenarios"]["seller_deal_detail"]["p95_ms"], 30_000)
		self.assertEqual(result["scenarios"]["seller_deal_detail"]["max_ms"], 30_000)
		self.assertFalse(result["http_pass"])

	def test_missing_duplicate_samples_wrong_actor_or_false_coverage_never_pass(self):
		manifest, _, _ = fixture()
		for mutation in ("missing", "duplicate", "actor", "rotation", "sql", "raw_sql", "mixed_run"):
			rows, completion = observations(manifest)
			if mutation == "missing":
				rows.pop()
			elif mutation == "duplicate":
				rows.append(rows[-1])
			elif mutation == "actor":
				rows[0]["matched"] = False
			elif mutation == "rotation":
				rows[-1]["case_index"] = 0
			elif mutation == "sql":
				completion["sql_coverage"] = True
			elif mutation == "mixed_run":
				rows[-1]["manifest_digest"] = "0" * 64
			else:
				rows[-1]["sql"] = "SELECT 'private-token'"
			with self.subTest(mutation=mutation), self.assertRaises(ContractError):
				summarize(manifest, rows, completion)

	def test_even_complete_fast_http_evidence_is_not_perf_acceptance(self):
		manifest, _, _ = fixture()
		rows, completion = observations(manifest)
		result = summarize(manifest, rows, completion)
		self.assertTrue(result["http_pass"])
		self.assertFalse(result["perf_01_ready"])
		self.assertIn("browser_action_to_ready", result["missing_evidence"])
		self.assertNotIn("@example.invalid", json.dumps(result))


class Handler(BaseHTTPRequestHandler):
	def log_message(self, *args):
		pass

	def do_POST(self):
		self.server.seen.append(
			(
				self.path,
				self.headers.get("Cookie"),
				self.headers.get("X-Frappe-CSRF-Token"),
				json.loads(self.rfile.read(int(self.headers["Content-Length"]))),
			)
		)
		status, body, redirect = self.server.reply
		self.send_response(status)
		if self.server.response_mode == "short_length":
			self.send_header("Content-Length", str(len(body) + 50))
		elif self.server.response_mode == "broken_chunk":
			self.send_header("Transfer-Encoding", "chunked")
		if redirect:
			self.send_header("Location", redirect)
		self.end_headers()
		if self.server.response_mode == "broken_chunk":
			self.wfile.write(b'20\r\n{"message":"private')
			self.close_connection = True
			return
		self.wfile.write(body)


class HTTPTests(unittest.TestCase):
	@classmethod
	def setUpClass(cls):
		cls.server = HTTPServer(("127.0.0.1", 0), Handler)
		cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
		cls.thread.start()

	@classmethod
	def tearDownClass(cls):
		cls.server.shutdown()
		cls.server.server_close()
		cls.thread.join()

	def setUp(self):
		manifest, bindings, _ = fixture()
		self.server.seen = []
		self.server.response_mode = "normal"
		self.server.reply = (200, b'{"message":"seller@example.invalid"}', None)
		env = {**manifest["environment"], "base_url": f"http://127.0.0.1:{self.server.server_port}"}
		with patch.dict(
			os.environ,
			{"CRM_PERF_SELLER_SID": "unit-secret-session", "CRM_PERF_SELLER_CSRF": "unit-secret-csrf"},
		):
			self.client = Client(env, bindings["actors"]["seller"])

	def test_real_request_authenticates_declared_actor_and_preserves_credentials_only_on_wire(self):
		result = self.client.authenticate()
		self.assertTrue(result["matched"])
		self.assertEqual(
			self.server.seen[0],
			("/api/method/frappe.auth.get_logged_user", "sid=unit-secret-session", "unit-secret-csrf", {}),
		)
		self.assertNotIn("secret", json.dumps(result))
		self.server.reply = (200, b'{"message":"Administrator"}', None)
		self.assertFalse(self.client.authenticate()["matched"])

	def test_real_http_error_and_redirect_remain_errors_without_response_body_or_follow(self):
		for code in (403, 500, 302):
			self.server.seen.clear()
			self.server.reply = (
				code,
				b"secret-provider-token SELECT password",
				"/steal" if code == 302 else None,
			)
			body, result = self.client.call("frappe.client.get", {"doctype": "CRM Deal", "name": "fictional"})
			self.assertIsNone(body)
			self.assertEqual(result["status"], code)
			self.assertEqual(result["error"], "http_error")
			self.assertEqual(len(self.server.seen), 1)
			self.assertNotIn("secret", json.dumps(result))

	def test_creation_open_thread_and_arbitrary_method_rejected_before_network(self):
		for method in (
			"crm.api.conversation_threads.open_thread",
			"taller.repair.repair_orders.create_and_link_repair_order",
			"frappe.client.insert",
		):
			with self.assertRaises(ContractError):
				self.client.call(method, {})
		self.assertEqual(self.server.seen, [])

	def test_actual_truncated_content_length_and_chunked_body_are_timed_transport_failures(self):
		for mode in ("short_length", "broken_chunk"):
			with self.subTest(mode=mode):
				self.server.response_mode = mode
				body, result = self.client.call(
					"frappe.client.get", {"doctype": "CRM Deal", "name": "fictional"}
				)
				self.assertIsNone(body)
				self.assertEqual(result["status"], 200)
				self.assertEqual(result["error"], "transport_error")
				self.assertGreater(result["elapsed_ms"], 0)
				self.assertNotIn("private", json.dumps(result))

	def test_projection_denial_or_missing_field_cannot_be_empty_success(self):
		self.assertFalse(matches({"message": []}, [{"path": ["message", 0, "name"], "digest": "a" * 64}]))
		self.server.reply = (200, b'{"exception":"sensitive failure"}', None)
		_, result = self.client.call("frappe.client.get", {})
		self.assertEqual(result["error"], "application_error")
		self.assertNotIn("sensitive", json.dumps(result))

	def test_actual_runner_keeps_failed_actor_and_response_checks_in_private_evidence(self):
		manifest, bindings, attestation = fixture()
		manifest["environment"]["base_url"] = self.client.environment["base_url"]
		attestation["base_url"] = self.client.environment["base_url"]
		manifest["environment"]["attestation_digest"] = checksum(attestation)
		env = {}
		for actor in bindings["actors"].values():
			env[actor["session_env"]] = "unit-secret-session"
			env[actor["csrf_env"]] = "unit-secret-csrf"
		with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, env):
			output = Path(directory) / "evidence"
			self.assertEqual(execute(manifest, bindings, attestation, output), 1)
			rows = [json.loads(line) for line in (output / "samples.ndjson").read_text().splitlines()]
			auth = [row for row in rows if row["kind"] == "auth"]
			self.assertEqual(sum(row["matched"] for row in auth), 1)
			self.assertEqual(len(auth), 4)
			warm = [
				row for row in rows if row.get("scenario") == "seller_deal_detail" and row["phase"] == "warm"
			]
			self.assertEqual(len(warm), 100)
			self.assertTrue(all(not row["ok"] for row in warm))
			for file in output.iterdir():
				self.assertNotIn("unit-secret", file.read_text())
				self.assertNotIn("@example.invalid", file.read_text())
			with self.assertRaises(ContractError):
				execute(manifest, bindings, attestation, output)


class SQLTests(unittest.TestCase):
	def test_real_sql_executes_and_query_fingerprints_omit_literals_parameters_and_results(self):
		class DB:
			def __init__(self):
				self.connection = sqlite3.connect(":memory:")

			def sql(self, query, parameters=()):
				return self.connection.execute(query, parameters).fetchall()

		db = DB()
		self.addCleanup(db.connection.close)
		manifest, _, attestation = fixture()
		probe = SQLProbe(
			db,
			b"unit-key-never-production" * 2,
			manifest=manifest,
			attestation=attestation,
			current_site=manifest["environment"]["site"],
		)
		original = db.sql
		with contextlib.redirect_stdout(io.StringIO()) as output:
			self.assertEqual(
				probe.call(lambda: db.sql("SELECT ?", ("secret-customer",))), [("secret-customer",)]
			)
			self.assertEqual(probe.call(lambda: db.sql("SELECT 'secret-token'")), [("secret-token",)])
			self.assertEqual(probe.call(lambda: db.sql("SELECT 'another-token'")), [("another-token",)])
		self.assertEqual(db.sql, original)
		evidence = probe.evidence()
		self.assertEqual(evidence["queries"], 3)
		self.assertEqual(len(evidence["shape_counts"]), 1)
		self.assertEqual(output.getvalue(), "")
		for secret in ("SELECT", "secret", "another", "unit-key"):
			self.assertNotIn(secret, json.dumps(evidence))
		with self.assertRaises(sqlite3.OperationalError):
			probe.call(lambda: db.sql("SELECT missing FROM no_table"))
		self.assertEqual(db.sql, original)
		self.assertEqual(probe.evidence()["failed_queries"], 1)
		self.assertEqual(probe.evidence()["coverage"], "local_native_call_only")

	def test_native_probe_requires_same_attested_disposable_site(self):
		manifest, _, attestation = fixture()
		with self.assertRaises(ContractError):
			SQLProbe(
				None, b"a" * 32, manifest=manifest, attestation=attestation, current_site="live.example.com"
			)


class TestSeed(unittest.TestCase):
	def setUp(self):
		self.temp = tempfile.TemporaryDirectory()
		self.addCleanup(self.temp.cleanup)
		self.root = Path(self.temp.name)
		self.site = "crm-perf-123456789abc.localhost"
		self.receipt = {
			"version": 1,
			"site": self.site,
			"created_at": datetime.now(timezone.utc).isoformat(),
			"anchor_date": datetime.now(timezone.utc).date().isoformat(),
			"database": {"name": "crm_perf_123456789abc", "host": "crm-perf-123456789abc-db", "port": 3306},
			"redis": {
				key: f"redis://crm-perf-123456789abc-redis:6379/{i}"
				for i, key in enumerate(("redis_cache", "redis_queue", "redis_socketio"))
			},
			"image": "sha256:" + "a" * 64,
			"topology_digest": "b" * 64,
			"network_internal": True,
			"workers_disabled": True,
			"scheduler_disabled": True,
			"outbound_disabled": True,
			"sources": {},
		}
		for app in REQUIRED_APPS:
			directory = self.root / "unit_fixture_sources" / app
			directory.mkdir(parents=True)
			# Synthetic files test the hashing guard only. They are never
			# imported or installed as application/dependency substitutes.
			body = b"# synthetic guard-only unit fixture\n"
			(directory / "hooks.py").write_bytes(body)
			self.receipt["sources"][app] = {
				"commit": "c" * 40,
				"root": str(directory),
				"files": {"hooks.py": hashlib.sha256(body).hexdigest()},
			}
		self.sites = self.root / "sites"
		(self.sites / self.site).mkdir(parents=True)
		self.config = {
			"db_name": self.receipt["database"]["name"],
			"db_host": self.receipt["database"]["host"],
			"db_port": 3306,
			**self.receipt["redis"],
			"mute_emails": True,
			"pause_scheduler": True,
		}
		self.write_config()

	def write_config(self):
		(self.sites / self.site / "site_config.json").write_text(json.dumps(self.config))

	def test_exact_counts_all_roles_stages_and_hot_histories(self):
		rows = list(activity_schedule("full"))
		self.assertEqual(len(rows), 50000)
		self.assertEqual(
			Counter(kind for kind, _, _ in rows),
			{"task": 25000, "comment": 15000, "note": 5000, "call": 5000},
		)
		self.assertEqual(len({(kind, index) for kind, index, _ in rows}), 50000)
		histories = Counter(parent for _, _, parent in rows)
		for parent in (0, 12, 14, 15):
			self.assertEqual(histories[parent], 5000)
			self.assertEqual(
				{kind for kind, _, record in rows if record == parent}, {"task", "comment", "note", "call"}
			)
		self.assertEqual((histories[1], histories[2]), (50, 500))
		self.assertLess(max(histories), 10000)
		preflight = [deal_recipe(i, "preflight") for i in range(96)]
		self.assertEqual({row["actor"] for row in preflight}, set(ACTORS))
		self.assertEqual({row["stage"] for row in preflight}, {key for key, _, _ in STAGES})
		self.assertTrue(any(not row["owner"] for row in preflight))
		repair_parents = [repair_parent(i, "preflight") for i in range(SIZES["preflight"]["repairs"])]
		self.assertEqual(len(repair_parents), 6)
		self.assertEqual(
			{preflight[i]["stage"] for i in repair_parents},
			{"open", "ongoing", "hold", "won", "lost", "history"},
		)
		self.assertTrue(all(preflight[i]["actor"] == "counter" for i in repair_parents))
		self.assertEqual(len({label(self.site, "deal", i) for i in range(10000)}), 10000)

	def test_expected_scope_is_not_learned_from_endpoint(self):
		own, other_branch, private, unassigned = (deal_recipe(i, "preflight") for i in (0, 6, 11, 95))
		self.assertTrue(expected_visible("seller_00", own))
		self.assertFalse(expected_visible("seller_00", other_branch))
		self.assertFalse(expected_visible("manager_b", private))
		self.assertTrue(expected_visible("broad_manager", private))
		self.assertTrue(expected_visible("counter", unassigned))
		self.assertFalse(expected_visible("manager_a", unassigned))

	def test_guard_accepts_only_matching_fresh_disposable_config(self):
		self.assertEqual(provision_guard(self.receipt, self.sites), self.sites)
		mutations = [
			("site", "ventas.example.com"),
			("workers_disabled", False),
			("scheduler_disabled", False),
			("outbound_disabled", False),
			("created_at", (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()),
			("created_at", (datetime.now(timezone.utc) + timedelta(seconds=60)).isoformat()),
		]
		for key, value in mutations:
			with self.subTest(key=key, value=value):
				changed = {**self.receipt, key: value}
				with self.assertRaises(ContractError):
					provision_guard(changed, self.sites)
		self.config["db_name"] = "some_other_database"
		self.write_config()
		with self.assertRaisesRegex(ContractError, "seed_config_database"):
			provision_guard(self.receipt, self.sites)

	def test_guard_refuses_changed_unlisted_source_and_remote_redis(self):
		source = Path(self.receipt["sources"]["crm"]["root"])
		(source / "unexpected.py").write_text("# added after provenance receipt\n")
		with self.assertRaisesRegex(ContractError, "seed_source_changed"):
			provision_guard(self.receipt, self.sites)
		changed = copy.deepcopy(self.receipt)
		changed["redis"]["redis_queue"] = "redis://production.example.com:6379"
		with self.assertRaisesRegex(ContractError, "seed_redis"):
			provision_guard(changed, self.sites)

	def test_journal_is_private_atomic_and_does_not_adopt_abandoned_temp(self):
		journal = self.root / "journal.json"
		atomic_json(journal, {"records": {"a": "native-id"}})
		self.assertEqual(journal.stat().st_mode & 0o777, 0o600)
		self.assertEqual(private_file(journal), journal)
		atomic_json(journal, {"records": {"a": "native-id", "b": "native-id-2"}})
		self.assertEqual(json.loads(journal.read_text())["records"]["b"], "native-id-2")
		journal.with_name("journal.json.new").write_text("interrupted")
		with self.assertRaises(FileExistsError):
			atomic_json(journal, {"records": {}})
		self.assertEqual(len(json.loads(journal.read_text())["records"]), 2)
		os.chmod(journal, 0o644)
		with self.assertRaisesRegex(ContractError, "seed_private_file"):
			private_file(journal)

	def test_resume_adopts_only_one_exact_native_identity_and_full_fields(self):
		# Crash after a DB commit but before the filesystem journal: one row
		# is recoverable. A vanished committed row or duplicate is not a retry.
		self.assertEqual(resume_name(None, ["native-1"]), "native-1")
		self.assertIsNone(resume_name(None, []))
		for recorded, found in ((None, ["a", "b"]), ({"name": "a"}, []), ({"name": "a"}, ["b"])):
			with self.assertRaises(ContractError):
				resume_name(recorded, found)
		fields = {"status": "Open", "probability": 0, "contacts": [{"contact": "contact-a"}]}
		verify_fields({**fields, "modified": "native timestamp"}, fields)
		with self.assertRaisesRegex(ContractError, "seed_record_drift"):
			verify_fields({**fields, "probability": 25}, fields)
		with self.assertRaisesRegex(ContractError, "seed_child_drift"):
			verify_fields({**fields, "contacts": []}, fields)

	def test_full_requires_complete_distinct_native_preflight_same_sources(self):
		proof = {
			"scale": "preflight",
			"site": "crm-perf-abcdef012345.localhost",
			"native_controllers": True,
			"sources_digest": checksum(self.receipt["sources"]),
			"counts": SIZES["preflight"],
			"scopes": {profile: {} for profile in PROFILES},
		}
		verify_preflight(proof, self.receipt)
		for key, value in (
			("site", self.site),
			("native_controllers", False),
			("counts", {"deals": 1}),
			("scopes", {}),
			("sources_digest", "f" * 64),
		):
			with self.subTest(key=key), self.assertRaises(ContractError):
				verify_preflight({**proof, key: value}, self.receipt)


class TestSeedIdentityLookup(unittest.TestCase):
	"""Adapter/recovery units with a strict DB double; not native SQL evidence."""

	def seed(self, matches, *, recorded=None, stored=None, error=None):
		self.events = []
		events = self.events

		class Database:
			# This subset uses the exact pinned Database.get_values keyword names.
			# No get_all/commit/rollback API: the lookup must retain its caller's
			# transaction and cannot fall back to an unlocked query.
			def get_values(self, doctype, filters, fieldname, *, pluck, limit, for_update):
				events.append(("lookup", doctype, filters, fieldname, pluck, limit, for_update))
				if error:
					raise error
				return matches

		class Document(dict):
			name = "existing"

			def check_permission(self, permission_type):
				events.append(("permission", permission_type))

		self.doc = Document(stored or {"title": "Fixture"})

		def get_doc(doctype, name):
			events.append(("load", doctype, name))
			return self.doc

		seed = object.__new__(Seed)
		seed.f = SimpleNamespace(db=Database(), get_doc=get_doc)
		seed.records = {"row": recorded} if recorded else {}
		seed.pending = 0
		return seed

	def ensure(self, seed):
		def create():
			self.events.append(("create",))
			return self.doc

		return seed.ensure("row", "CRM Task", {"title": "Fixture"}, {"title": "Fixture"}, create=create)

	def test_adopts_current_committed_identity_without_another_insert(self):
		seed = self.seed(["existing"])
		self.assertIs(self.ensure(seed), self.doc)
		self.assertEqual(
			self.events,
			[
				("lookup", "CRM Task", {"title": "Fixture"}, "name", True, 2, True),
				("load", "CRM Task", "existing"),
				("permission", "read"),
			],
		)
		self.assertEqual(seed.records["row"]["name"], "existing")

	def test_current_absence_uses_declared_creator_without_committing(self):
		seed = self.seed([])
		self.assertIs(self.ensure(seed), self.doc)
		self.assertEqual(self.events[0][-3:], (True, 2, True))
		self.assertEqual(self.events[1:], [("create",)])
		self.assertEqual(seed.pending, 1)

	def test_ambiguous_missing_or_changed_identity_is_not_recreated(self):
		cases = (
			({"matches": ["existing", "duplicate"]}, "seed_duplicate_identity"),
			({"matches": [], "recorded": {"name": "existing"}}, "seed_record_missing"),
			({"matches": ["other"], "recorded": {"name": "existing"}}, "seed_identity_changed"),
			({"matches": ["existing"], "stored": {"title": "Changed"}}, "seed_record_drift"),
		)
		for arguments, code in cases:
			with self.subTest(code=code):
				seed = self.seed(**arguments)
				before = copy.deepcopy(seed.records)
				with self.assertRaisesRegex(ContractError, code):
					self.ensure(seed)
				self.assertNotIn(("create",), self.events)
				self.assertEqual(seed.records, before)

	def test_database_failure_propagates_without_creation_or_transaction_retry(self):
		error = RuntimeError("fixture database failure")
		seed = self.seed([], error=error)
		with self.assertRaises(RuntimeError) as raised:
			self.ensure(seed)
		self.assertIs(raised.exception, error)
		self.assertEqual(len(self.events), 1)
		self.assertEqual(seed.records, {})


class TestSeedActivityDistribution(unittest.TestCase):
	"""Pure native-query adapter/postcondition tests, not database execution."""

	def seed(self, distributions=None, *, error=None):
		self.expected = {
			"task": {"parent-a": 2, "parent-b": 1},
			"comment": {"parent-a": 3},
			"note": {"parent-b": 1},
			"call": {},
		}
		self.calls = []
		counts = copy.deepcopy(self.expected if distributions is None else distributions)
		kinds = {"CRM Task": "task", "Comment": "comment", "FCRM Note": "note", "CRM Call Log": "call"}

		class Row(dict):
			@property
			def row_count(self):
				return self["row_count"]

		def get_all(doctype, *, fields, filters, group_by, limit_page_length, order_by=None):
			# Pinned988 rejects SQL function strings. The adapter's supported
			# grouped form must retain scope, grouping and every result row.
			kind = kinds[doctype]
			field = "reference_name" if kind == "comment" else "reference_docname"
			self.assertEqual(fields, [field, {"COUNT": "name", "as": "row_count"}])
			self.assertEqual(group_by, field)
			self.assertIsNone(order_by)
			self.assertEqual(limit_page_length, 0)
			self.assertEqual(
				filters,
				{
					"reference_doctype": "CRM Deal",
					**({"comment_type": "Comment"} if kind == "comment" else {}),
				},
			)
			self.calls.append(kind)
			if error is not None:
				raise error
			return [Row({field: parent, "row_count": n}) for parent, n in counts[kind].items()]

		seed = object.__new__(Seed)
		seed.f = SimpleNamespace(get_all=get_all)
		return seed

	def test_exact_four_kind_distribution_including_empty_kind(self):
		seed = self.seed()
		seed._verify_activity_distribution(self.expected)
		self.assertEqual(self.calls, ["task", "comment", "note", "call"])

	def test_missing_extra_and_wrong_parent_counts_are_rejected(self):
		for kind in ("task", "comment", "note", "call"):
			self.seed()
			original = copy.deepcopy(self.expected)
			mutations = {"extra": {**original[kind], "foreign-parent": 1}}
			if original[kind]:
				parent = next(iter(original[kind]))
				mutations["missing"] = {k: v for k, v in original[kind].items() if k != parent}
				mutations["wrong_count"] = {**original[kind], parent: original[kind][parent] + 1}
			for case, values in mutations.items():
				with self.subTest(kind=kind, case=case):
					seed = self.seed({**original, kind: values})
					with self.assertRaisesRegex(ContractError, "seed_activity_distribution"):
						seed._verify_activity_distribution(self.expected)

	def test_query_failure_propagates_without_partial_acceptance_or_retry(self):
		error = RuntimeError("fixture query failure")
		seed = self.seed(error=error)
		with self.assertRaises(RuntimeError) as raised:
			seed._verify_activity_distribution(self.expected)
		self.assertIs(raised.exception, error)
		self.assertEqual(self.calls, ["task"])


class TestCounterCompanyPermissionSetup(unittest.TestCase):
	"""Native-port doubles only; real permission/CompanyB proof stays pending."""

	def seed(self, *, custom=False):
		self.role = "PERF Company Read abcdefabcdef"
		self.manager_role = "PERF Manager Company Read abcdefabcdef"
		baseline = {
			**company_read_rule("Existing role"),
			"name": "old-rule",
			"modified": "original",
			"if_owner": 1,
			"export": 1,
		}
		self.rows = {
			"DocPerm": [copy.deepcopy(baseline)],
			"Custom DocPerm": [copy.deepcopy(baseline)] if custom else [],
		}
		self.events = []
		self.permission_type = [{"doc_type": "User", "perm_type": "impersonate"}]
		rows, events = self.rows, self.events
		case = self
		# Independent retained SQL columns, not inferred from the proposed rule.
		columns = set(
			"name creation modified modified_by owner docstatus idx role parent permlevel if_owner read write create delete submit cancel amend report export import share print email select mask impersonate _user_tags _comments _assign _liked_by".split()
		)
		self.rows["Custom DocPerm"] = [
			{k: v for k, v in row.items() if k in columns} for row in self.rows["Custom DocPerm"]
		]

		class Document(dict):
			@property
			def name(self):
				return self["name"]

			def check_permission(self, permission_type):
				events.append(("record_permission", permission_type))

			def insert(self):
				case.assertEqual(self["doctype"], "Custom DocPerm")
				self["name"] = "task-rule-" + str(len(rows["Custom DocPerm"]))
				rows["Custom DocPerm"].append(copy.deepcopy({k: v for k, v in self.items() if k in columns}))
				events.append(("insert",))
				return self

		class Database:
			def get_values(
				self,
				doctype,
				filters,
				fieldname,
				*,
				for_update,
				as_dict=False,
				order_by=None,
				pluck=False,
				limit=None,
			):
				case.assertTrue(for_update)
				if doctype == "Permission Type":
					case.assertEqual(filters, {"name": "user_impersonate"})
					case.assertEqual(fieldname, ["doc_type", "perm_type"])
					case.assertTrue(as_dict)
					case.assertEqual(limit, 2)
					return copy.deepcopy(case.permission_type)
				result = [r for r in rows[doctype] if all(r.get(k) == v for k, v in filters.items())]
				if fieldname == "name":
					case.assertTrue(pluck)
					case.assertEqual(limit, 2)
					return [r["name"] for r in result][:limit]
				case.assertEqual(fieldname, "*")
				case.assertTrue(as_dict)
				case.assertEqual(order_by, "name")
				return copy.deepcopy(sorted(result, key=lambda r: r["name"]))

		def get_doc(value, name=None):
			return Document(
				value if isinstance(value, dict) else next(r for r in rows[value] if r["name"] == name)
			)

		def get_meta(doctype, *, cached):
			self.assertFalse(cached)
			# Native988 base fields plus its canonical user_impersonate field.
			fields = "role permlevel if_owner read write create delete submit cancel amend report export import share print email select mask impersonate".split()
			if doctype == "Custom DocPerm":
				fields.append("parent")
			return SimpleNamespace(fields=[SimpleNamespace(fieldname=k, fieldtype="Data") for k in fields])

		def setup_custom_perms(parent):
			self.assertEqual(parent, "Company")
			self.assertEqual(rows["Custom DocPerm"], [])
			events.append(("native_copy",))
			rows["Custom DocPerm"] = [
				{**{k: copy.deepcopy(v) for k, v in r.items() if k in columns}, "name": "copied-" + r["name"]}
				for r in rows["DocPerm"]
			]

		self.enterContext(
			patch.dict(
				"sys.modules", {"frappe.permissions": SimpleNamespace(setup_custom_perms=setup_custom_perms)}
			)
		)
		seed = object.__new__(Seed)
		seed.f = SimpleNamespace(db=Database(), get_doc=get_doc, get_meta=get_meta, as_json=json.dumps)
		seed.records = {}
		seed.journal = {"records": seed.records}
		seed.pending = 0
		seed.save = lambda: events.append(("journal", copy.deepcopy(seed.journal)))
		return seed

	def setup_rule(self, seed):
		seed._prepare_company_permission_plan(self.role, self.manager_role)
		seed._ensure_counter_company_read(self.role)

	def test_initial_setup_copies_native_defaults_and_declares_every_right(self):
		seed = self.seed()
		before = copy.deepcopy(self.rows["DocPerm"])
		self.setup_rule(seed)
		self.assertEqual(self.events[0][0], "journal")
		self.assertIn(("native_copy",), self.events)
		self.assertEqual(self.rows["DocPerm"], before)
		rule = next(row for row in self.rows["Custom DocPerm"] if row["role"] == self.role)
		self.assertEqual(
			{right: rule[right] for right in COMPANY_RIGHTS},
			{right: int(right == "read") for right in COMPANY_RIGHTS},
		)
		self.assertEqual((rule["permlevel"], rule["if_owner"]), (0, 0))
		# In particular, native export default1 must not leak into our rule.
		self.assertEqual(rule["export"], 0)
		self.assertEqual(rule["impersonate"], 0)
		self.assertNotIn("parenttype", rule)
		self.assertNotIn("parentfield", rule)

	def test_existing_custom_rows_are_preserved_without_copying_or_rewriting(self):
		seed = self.seed(custom=True)
		before = copy.deepcopy(self.rows["Custom DocPerm"])
		self.setup_rule(seed)
		self.assertNotIn(("native_copy",), self.events)
		self.assertEqual([r for r in self.rows["Custom DocPerm"] if r["role"] != self.role], before)

	def test_exact_completed_rule_is_reused_without_second_insert(self):
		seed = self.seed()
		self.setup_rule(seed)
		before = copy.deepcopy(self.rows)
		seed.pending = 0  # Model a completed outer checkpoint, not a SQL commit.
		self.setup_rule(seed)
		self.assertEqual(self.rows, before)
		self.assertEqual(self.events.count(("insert",)), 1)
		self.assertEqual(self.events.count(("native_copy",)), 1)

	def test_changed_duplicate_or_missing_task_rule_is_not_repaired_on_resume(self):
		for mode in ("export", "write", "if_owner", "permlevel", "duplicate", "missing"):
			with self.subTest(mode=mode):
				seed = self.seed()
				self.setup_rule(seed)
				row = next(r for r in self.rows["Custom DocPerm"] if r["role"] == self.role)
				if mode == "duplicate":
					self.rows["Custom DocPerm"].append({**row, "name": "duplicate"})
				elif mode == "missing":
					self.rows["Custom DocPerm"].remove(row)
				else:
					row[mode] = 1
				before = copy.deepcopy(self.rows)
				with self.assertRaises(ContractError):
					seed._ensure_counter_company_read(self.role)
				self.assertEqual(self.rows, before)

	def test_full_existing_row_and_copied_semantic_drift_fail_closed(self):
		for custom, target, field in (
			(True, "Custom DocPerm", "modified"),
			(False, "Custom DocPerm", "mask"),
			(False, "DocPerm", "export"),
		):
			with self.subTest(custom=custom, target=target, field=field):
				seed = self.seed(custom=custom)
				self.setup_rule(seed)
				self.rows[target][0][field] = "changed"
				before = copy.deepcopy(self.rows)
				with self.assertRaises(ContractError):
					seed._ensure_counter_company_read(self.role)
				self.assertEqual(self.rows, before)

	def test_unknown_schema_unowned_rule_or_uncommitted_plan_is_rejected(self):
		for mode in ("schema", "unowned", "pending", "permission_type"):
			with self.subTest(mode=mode):
				seed = self.seed()
				if mode == "schema":
					seed.f.get_meta = lambda *a, **k: SimpleNamespace(fields=[])
				elif mode == "permission_type":
					self.permission_type = [{"doc_type": "Company", "perm_type": "impersonate"}]
				elif mode == "unowned":
					self.rows["Custom DocPerm"] = [{**company_read_rule(self.role), "name": "foreign"}]
				else:
					seed.pending = 1
				with self.assertRaises(ContractError):
					seed._prepare_company_permission_plan(self.role, self.manager_role)
				self.assertEqual(self.events, [])

	def access_seed(self, mode=None):
		seed = self.seed()
		self.setup_rule(seed)
		seed.tag = "abcdefabcdef"
		seed.records.update(
			{
				key: {"name": value}
				for key, value in {
					"company_read_role": self.role,
					"company_a": "CompanyA",
					"company_b": "CompanyB",
				}.items()
			}
		)
		f = seed.f
		f.session = SimpleNamespace(user="Administrator")
		f.set_user = lambda user: setattr(f.session, "user", user)
		f.PermissionError = PermissionError
		case = self

		class Company:
			def __init__(self, name):
				self.name = name

			def check_permission(self, right):
				case.assertEqual(f.session.user, seed.user("counter"))
				if self.name == "CompanyB" and mode != "foreign_check":
					raise PermissionError

		f.get_doc = lambda doctype, name: Company(name)

		def get_list(doctype, **kwargs):
			self.assertEqual(f.session.user, seed.user("counter"))
			self.assertEqual(doctype, "Company")
			self.assertEqual(kwargs["filters"], {"name": ["in", ["CompanyA", "CompanyB"]]})
			return ["CompanyA", "CompanyB"] if mode == "foreign_list" else ["CompanyA"]

		def has_permission(doctype, right, *, doc):
			self.assertEqual(f.session.user, seed.user("counter"))
			return (doc.name == "CompanyB" and mode == "foreign_read") or (
				doc.name == "CompanyA"
				and ((right == "read" and mode != "own_read") or (right == "export" and mode == "export"))
			)

		f.get_list = get_list
		f.has_permission = has_permission
		f.get_all = lambda *a, **k: (
			[seed.user("counter"), "other"] if mode == "audience" else [seed.user("counter")]
		)
		return seed

	def test_counter_access_postcondition_uses_actual_actor_and_restores_it(self):
		seed = self.access_seed()
		seed._verify_counter_company_access()
		self.assertEqual(seed.f.session.user, "Administrator")

	def test_unexpected_native_access_result_refuses_seed_and_restores_actor(self):
		for mode in ("foreign_list", "foreign_read", "foreign_check", "own_read", "export", "audience"):
			with self.subTest(mode=mode):
				seed = self.access_seed(mode)
				with self.assertRaises(ContractError):
					seed._verify_counter_company_access()
				self.assertEqual(seed.f.session.user, "Administrator")

	def test_manager_rule_is_separate_read_only_and_preserves_all_prior_grants(self):
		for custom in (False, True):
			with self.subTest(custom=custom):
				seed = self.seed(custom=custom)
				self.rows["User Permission"] = [
					{"user": "scoped", "allow": "Company", "for_value": "CompanyA"}
				]
				self.setup_rule(seed)
				before = copy.deepcopy(self.rows)
				seed._ensure_manager_company_read(self.manager_role)
				self.assertEqual(self.rows["DocPerm"], before["DocPerm"])
				self.assertEqual(self.rows["User Permission"], before["User Permission"])
				self.assertEqual(
					[r for r in self.rows["Custom DocPerm"] if r["role"] != self.manager_role],
					before["Custom DocPerm"],
				)
				rule = next(r for r in self.rows["Custom DocPerm"] if r["role"] == self.manager_role)
				self.assertEqual(
					{k: rule[k] for k in company_read_rule(self.manager_role)},
					company_read_rule(self.manager_role),
				)
				self.assertNotIn("parenttype", rule)
				self.assertNotIn("parentfield", rule)
				self.assertEqual(self.events.count(("native_copy",)), int(not custom))

	def test_manager_completed_rule_reloads_without_second_insert(self):
		seed = self.seed()
		self.setup_rule(seed)
		seed._ensure_manager_company_read(self.manager_role)
		before = copy.deepcopy(self.rows)
		seed.pending = 0
		self.setup_rule(seed)
		seed._ensure_manager_company_read(self.manager_role)
		self.assertEqual(self.rows, before)
		self.assertEqual(self.events.count(("insert",)), 2)

	def test_manager_conflicting_missing_or_duplicate_rule_is_not_repaired(self):
		for mode in ("export", "write", "mask", "if_owner", "permlevel", "duplicate", "missing"):
			with self.subTest(mode=mode):
				seed = self.seed()
				self.setup_rule(seed)
				seed._ensure_manager_company_read(self.manager_role)
				row = next(r for r in self.rows["Custom DocPerm"] if r["role"] == self.manager_role)
				if mode == "duplicate":
					self.rows["Custom DocPerm"].append({**row, "name": "duplicate"})
				elif mode == "missing":
					self.rows["Custom DocPerm"].remove(row)
				else:
					row[mode] = 1
				before = copy.deepcopy(self.rows)
				with self.assertRaises(ContractError):
					seed._ensure_manager_company_read(self.manager_role)
				self.assertEqual(self.rows, before)

	def test_unowned_manager_role_or_counter_role_alias_is_refused_before_writes(self):
		for mode in ("unowned", "alias"):
			with self.subTest(mode=mode):
				seed = self.seed()
				if mode == "unowned":
					self.rows["Custom DocPerm"] = [
						{**company_read_rule(self.manager_role), "name": "foreign"}
					]
				with self.assertRaises(ContractError):
					seed._prepare_company_permission_plan(
						self.role, self.role if mode == "alias" else self.manager_role
					)
				self.assertEqual(self.events, [])

	def manager_access_seed(self, mode=None):
		seed = self.seed()
		self.setup_rule(seed)
		seed._ensure_manager_company_read(self.manager_role)
		seed.tag = "abcdefabcdef"
		seed.records.update(
			{
				key: {"name": value}
				for key, value in {
					"manager_company_read_role": self.manager_role,
					"company_a": "CompanyA",
					"company_b": "CompanyB",
				}.items()
			}
		)
		f = seed.f
		f.session = SimpleNamespace(user="Administrator")
		f.set_user = lambda user: setattr(f.session, "user", user)
		f.PermissionError = PermissionError
		self.manager_validations = []
		allowed = {
			seed.user("manager_a"): ["CompanyA"],
			seed.user("manager_b"): ["CompanyB"],
			seed.user("broad_manager"): ["CompanyA", "CompanyB"],
		}
		case = self

		class Company:
			def __init__(self, name):
				self.name = name

			def check_permission(self, right):
				case.assertEqual(right, "read")
				case.assertIn(f.session.user, allowed)
				if self.name not in allowed[f.session.user] and mode != "foreign_check":
					raise PermissionError

		f.get_doc = lambda doctype, name: Company(name)

		def get_list(doctype, **kwargs):
			self.assertEqual(doctype, "Company")
			self.assertIn(f.session.user, allowed)
			self.assertEqual(kwargs["filters"], {"name": ["in", ["CompanyA", "CompanyB"]]})
			return ["CompanyA", "CompanyB"] if mode == "foreign_list" else allowed[f.session.user]

		def has_permission(doctype, right, *, doc):
			self.assertEqual(doctype, "Company")
			self.assertIn(f.session.user, allowed)
			if right == "read":
				return (doc.name in allowed[f.session.user] and mode != "own_read") or mode == "foreign_read"
			return right == "export" and mode == "export"

		def validate_company(name):
			self.assertIn(name, allowed[f.session.user])
			self.manager_validations.append((f.session.user, name))
			if mode == "owning_guard":
				raise PermissionError

		self.enterContext(
			patch.dict(
				"sys.modules",
				{"crm.pipeline.services.configuration": SimpleNamespace(validate_company=validate_company)},
			)
		)
		f.get_list = get_list
		f.has_permission = has_permission
		f.get_all = lambda *args, **kwargs: [
			*allowed,
			*([seed.user("counter")] if mode == "audience" else []),
		]
		return seed

	def test_manager_scope_checks_each_real_actor_and_owning_guard_contract(self):
		seed = self.manager_access_seed()
		proof = seed._verify_manager_company_access()
		self.assertEqual(seed.f.session.user, "Administrator")
		self.assertEqual(len(self.manager_validations), 4)
		self.assertEqual(proof["actors"]["manager_a"]["visible_companies"], ["a"])
		self.assertEqual(proof["actors"]["manager_b"]["visible_companies"], ["b"])
		self.assertEqual(proof["actors"]["broad_manager"]["visible_companies"], ["a", "b"])
		self.assertTrue(proof["managers_only"])

	def test_manager_unexpected_authority_or_audience_fails_and_restores_actor(self):
		for mode in (
			"foreign_list",
			"foreign_read",
			"foreign_check",
			"own_read",
			"export",
			"audience",
			"owning_guard",
		):
			with self.subTest(mode=mode):
				seed = self.manager_access_seed(mode)
				with self.assertRaises((ContractError, PermissionError)):
					seed._verify_manager_company_access()
				self.assertEqual(seed.f.session.user, "Administrator")


class TestSeedCustomerContacts(unittest.TestCase):
	"""Strict native API adapters; not executed native controller evidence."""

	def setUp(self):
		import sys
		from types import ModuleType

		self.events = []
		self.rows = {}
		self.denied = set()
		self.hidden = set()
		self.list_denied = set()
		self.title = "PERF abc123 A"
		test = self

		class Document(dict):
			def __getattr__(self, key):
				return self.get(key)

			def __setattr__(self, key, value):
				self[key] = value

			def check_permission(self, permission_type):
				test.events.append(("permission", self.doctype, self.name, permission_type))
				if (self.doctype, self.name) in test.denied:
					raise PermissionError("native read denied")

			def insert(self):
				self.name = "fallback-contact"
				test.events.append(("insert", self.doctype, self.name))
				test.rows[(self.doctype, self.name)] = self
				return self

			def save(self):
				test.events.append(("save", self.doctype, self.name))
				return self

		self.Document = Document
		self.customer = Document(doctype="Customer", name="customer-a", customer_primary_contact=None)
		self.rows[("Customer", self.customer.name)] = self.customer

		class Database:
			def get_values(
				self, doctype, filters, fieldname, *, limit, for_update, pluck=False, as_dict=False
			):
				test.events.append(("query", doctype, copy.deepcopy(filters), fieldname, limit, for_update))
				if doctype == "Contact":
					return [
						doc.name
						for (dt, _), doc in test.rows.items()
						if dt == doctype and all(doc.get(k) == v for k, v in filters.items())
					][:limit]
				test.assertEqual(doctype, "Dynamic Link")
				test.assertEqual(filters["parenttype"], "Contact")
				test.assertEqual(filters["parentfield"], "links")
				rows = []
				for (dt, _), doc in test.rows.items():
					if dt != "Contact":
						continue
					for link in doc.links:
						row = dict(link, parent=doc.name, parenttype="Contact", parentfield="links")
						if all(row.get(k) == v for k, v in filters.items()):
							rows.append(row[fieldname] if pluck else {k: row[k] for k in fieldname})
				return rows[:limit]

		def get_doc(doctype, name=None, **kwargs):
			if isinstance(doctype, dict):
				return Document(copy.deepcopy(doctype))
			self.events.append(("load", doctype, name, kwargs))
			return self.rows[(doctype, name)]

		def get_list(doctype, *, filters, pluck, limit_page_length):
			self.assertEqual((doctype, pluck, limit_page_length), ("Contact", "name", 1))
			return [] if filters["name"] in self.list_denied else [filters["name"]]

		fields = ModuleType("crm.permissions.activity_history")
		fields._fields = lambda doctype, user, parenttype=None: (
			{
				"Customer": {"customer_primary_contact"},
				"Contact": {"links", "is_primary_contact", "first_name"},
				"Dynamic Link": {"link_doctype", "link_name"},
			}[doctype]
			- self.hidden
		)
		self.modules = patch.dict(sys.modules, {fields.__name__: fields})
		self.modules.start()
		self.addCleanup(self.modules.stop)
		self.seed = object.__new__(Seed)
		self.seed.f = SimpleNamespace(
			db=Database(), get_doc=get_doc, get_list=get_list, session=SimpleNamespace(user="Administrator")
		)
		self.seed.records = {"customer_a": {"doctype": "Customer", "name": "customer-a"}}
		self.seed.pending = 0

	def contact(
		self, name="native-primary", *, linked_customer="customer-a", primary=True, first_name="Native first"
	):
		doc = self.Document(
			doctype="Contact",
			name=name,
			first_name=first_name,
			is_primary_contact=1,
			links=[{"link_doctype": "Customer", "link_name": linked_customer}],
		)
		self.rows[("Contact", name)] = doc
		if primary:
			self.customer.customer_primary_contact = name
		return doc

	def run_contact(self):
		return self.seed._ensure_customer_contact("a", self.title)

	def writes(self):
		return [event for event in self.events if event[0] in ("insert", "save")]

	def test_native_primary_is_reused_without_name_rewrite_or_write(self):
		doc = self.contact(first_name="PERF")
		before = copy.deepcopy(doc)
		self.assertIs(self.run_contact(), doc)
		self.assertEqual(doc, before)
		self.assertEqual(self.writes(), [])
		self.assertEqual(self.seed.records["contact_a"]["name"], "native-primary")
		self.assertTrue(all(e[-1] is True and e[-2] == 2 for e in self.events if e[0] == "query"))

	def test_absent_hook_creates_exact_one_native_contact_and_binds_customer(self):
		created = self.run_contact()
		self.assertEqual(created.first_name, self.title)
		self.assertEqual(self.customer.customer_primary_contact, created.name)
		self.assertEqual(
			self.writes(), [("insert", "Contact", created.name), ("save", "Customer", "customer-a")]
		)
		self.assertIs(self.run_contact(), created)
		self.assertEqual(len(self.writes()), 2)

	def test_unjournaled_native_primary_recovery_does_not_create_again(self):
		self.contact()
		self.run_contact()
		del self.seed.records["contact_a"]
		self.assertEqual(self.run_contact().name, "native-primary")
		self.assertEqual(self.writes(), [])

	def test_interrupted_fallback_adopts_only_exact_task_owned_link(self):
		doc = self.contact(primary=False, first_name=self.title)
		self.assertIs(self.run_contact(), doc)
		self.assertEqual(self.customer.customer_primary_contact, doc.name)
		self.assertEqual(self.writes(), [("save", "Customer", "customer-a")])

	def test_missing_primary_after_journal_is_not_rebound(self):
		self.contact()
		self.run_contact()
		self.customer.customer_primary_contact = None
		with self.assertRaisesRegex(ContractError, "seed_contact_primary_missing"):
			self.run_contact()
		self.assertEqual(self.writes(), [])

	def test_changed_primary_fails_existing_identity_guard(self):
		self.contact()
		self.run_contact()
		self.rows.pop(("Contact", "native-primary"))
		self.contact(name="different-primary")
		with self.assertRaisesRegex(ContractError, "seed_identity_changed"):
			self.run_contact()
		self.assertEqual(self.writes(), [])

	def test_foreign_primary_link_rejected_before_adoption(self):
		self.contact(linked_customer="other-customer")
		with self.assertRaisesRegex(ContractError, "seed_contact_primary_link"):
			self.run_contact()
		self.assertNotIn("contact_a", self.seed.records)
		self.assertEqual(self.writes(), [])

	def test_second_contact_for_customer_fails_without_master_count_waiver(self):
		self.contact()
		self.contact(name="duplicate", primary=False)
		with self.assertRaisesRegex(ContractError, "seed_contact_ambiguous_customer"):
			self.run_contact()
		self.assertEqual(self.writes(), [])

	def test_second_link_to_another_customer_is_not_adopted(self):
		doc = self.contact()
		doc.links.append({"link_doctype": "Customer", "link_name": "other-customer"})
		with self.assertRaisesRegex(ContractError, "seed_contact_customer_link"):
			self.run_contact()
		self.assertEqual(self.writes(), [])

	def test_unowned_fallback_link_is_not_adopted(self):
		self.contact(primary=False, first_name="Unrelated person")
		with self.assertRaisesRegex(ContractError, "seed_record_drift"):
			self.run_contact()
		self.assertEqual(self.writes(), [])

	def test_customer_or_contact_native_read_denial_stops_without_writes(self):
		self.contact()
		for identity in (("Customer", "customer-a"), ("Contact", "native-primary")):
			with self.subTest(identity=identity):
				self.denied.add(identity)
				with self.assertRaises(PermissionError):
					self.run_contact()
				self.denied.clear()
		self.assertEqual(self.writes(), [])

	def test_native_list_and_parent_child_field_denials_stop_without_writes(self):
		self.contact()
		self.list_denied.add("native-primary")
		with self.assertRaisesRegex(ContractError, "seed_contact_list_permission"):
			self.run_contact()
		self.list_denied.clear()
		for field in ("customer_primary_contact", "links", "link_name", "is_primary_contact"):
			with self.subTest(field=field):
				self.hidden.add(field)
				with self.assertRaisesRegex(ContractError, "seed_contact_field_permission"):
					self.run_contact()
				self.hidden.clear()
		self.assertEqual(self.writes(), [])

	def test_controller_changed_primary_fails_before_journal_checkpoint(self):
		self.seed.pending = 99

		def changed_primary(doc):
			doc.customer_primary_contact = None
			return doc

		with (
			patch.object(self.Document, "save", changed_primary),
			patch.object(self.seed, "checkpoint") as checkpoint,
		):
			with self.assertRaisesRegex(ContractError, "seed_contact_binding_changed"):
				self.run_contact()
			checkpoint.assert_not_called()
		self.assertNotIn("contact_a", self.seed.records)
		self.assertEqual(self.seed.pending, 99)

	def test_database_error_never_turns_into_missing_contact_or_retry(self):
		with patch.object(self.seed.f.db, "get_values", side_effect=OSError("native outage")):
			with self.assertRaises(OSError):
				self.run_contact()
		self.assertEqual(self.writes(), [])
