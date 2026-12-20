import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.exceptions import BusinessLogicError, NotFoundError
from app.core.security import get_current_user
from app.routes.achievements import router
from app.services import achievement_service


class FakeQuery:
    def __init__(self, table_name, response_data, calls, failure=None):
        self.table_name = table_name
        self.response_data = response_data
        self.calls = calls
        self.failure = failure

    def select(self, fields):
        self.calls.append((self.table_name, "select", fields))
        return self

    def eq(self, column, value):
        self.calls.append((self.table_name, "eq", column, value))
        return self

    def order(self, column, desc=False):
        self.calls.append((self.table_name, "order", column, desc))
        return self

    def insert(self, values):
        self.calls.append((self.table_name, "insert", values))
        return self

    def update(self, values):
        self.calls.append((self.table_name, "update", values))
        return self

    def delete(self):
        self.calls.append((self.table_name, "delete"))
        return self

    def execute(self):
        if self.failure:
            raise self.failure
        return SimpleNamespace(data=self.response_data)


class FakeSupabase:
    def __init__(self, student_rows=None, achievement_rows=None, failure=None):
        self.student_rows = student_rows
        self.achievement_rows = achievement_rows
        self.failure = failure
        self.calls = []

    def table(self, name):
        data = self.student_rows if name == "students" else self.achievement_rows
        return FakeQuery(name, data, self.calls, self.failure)


class AchievementServiceTests(unittest.TestCase):
    def test_empty_achievement_rows_return_empty_list_for_student(self):
        db = FakeSupabase(student_rows=[{"id": 41}], achievement_rows=[])

        with patch.object(achievement_service, "get_supabase", return_value=db):
            result = achievement_service.list_my_achievements({"id": 123})

        self.assertEqual(result, [])
        self.assertIn(("students", "eq", "user_id", 123), db.calls)
        self.assertIn(("student_achievements", "eq", "student_id", 41), db.calls)

    def test_null_achievement_rows_are_a_valid_empty_result(self):
        db = FakeSupabase(student_rows=[{"id": 41}], achievement_rows=None)

        with patch.object(achievement_service, "get_supabase", return_value=db):
            result = achievement_service.list_my_achievements({"id": 123})

        self.assertEqual(result, [])

    def test_one_and_multiple_achievements_are_returned_without_losing_fields(self):
        rows = [
            {"id": 5, "title": "Award", "issuer": None, "description": None},
            {"id": 4, "title": "Certificate", "issuer": "SBIT", "issue_date": "2026-01-20"},
        ]
        db = FakeSupabase(student_rows=[{"id": 41}], achievement_rows=rows)

        with patch.object(achievement_service, "get_supabase", return_value=db):
            result = achievement_service.list_my_achievements({"id": 123})

        self.assertEqual(result, rows)
        selected = next(call[2] for call in db.calls if call[0] == "student_achievements" and call[1] == "select")
        self.assertIn("issue_date", selected)
        self.assertIn("certificate_url", selected)
        self.assertIn(("student_achievements", "order", "created_at", True), db.calls)

    def test_missing_student_mapping_is_not_misreported_as_empty_achievements(self):
        db = FakeSupabase(student_rows=[], achievement_rows=[])

        with patch.object(achievement_service, "get_supabase", return_value=db):
            with self.assertRaises(NotFoundError):
                achievement_service.list_my_achievements({"id": 123})

    def test_create_uses_authenticated_student_mapping_and_pending_status(self):
        db = FakeSupabase(student_rows=[{"id": 41}], achievement_rows=[{"id": 5, "title": "Award"}])
        request = achievement_service.AchievementCreate(title="Award")

        with patch.object(achievement_service, "get_supabase", return_value=db):
            achievement_service.create_achievement(request, {"id": 123})

        insert = next(call[2] for call in db.calls if call[0] == "student_achievements" and call[1] == "insert")
        self.assertEqual(insert["student_id"], 41)
        self.assertEqual(insert["status"], "Pending")
        self.assertIn(("students", "eq", "user_id", 123), db.calls)

    def test_update_and_delete_mutations_remain_scoped_to_authenticated_student(self):
        row = {"id": 5, "student_id": 41, "title": "Award", "status": "Pending"}
        db = FakeSupabase(student_rows=[{"id": 41}], achievement_rows=[row])
        request = achievement_service.AchievementUpdate(title="Updated Award")

        with patch.object(achievement_service, "get_supabase", return_value=db):
            achievement_service.update_achievement(5, request, {"id": 123})
            achievement_service.delete_achievement(5, {"id": 123})

        mutation_filters = [
            call for call in db.calls
            if call[0] == "student_achievements" and call[1] == "eq"
        ]
        self.assertGreaterEqual(mutation_filters.count(("student_achievements", "eq", "student_id", 41)), 4)

    def test_unexpected_database_response_is_a_server_error(self):
        db = FakeSupabase(student_rows=[{"id": 41}], achievement_rows={"items": []})

        with patch.object(achievement_service, "get_supabase", return_value=db):
            with self.assertRaises(BusinessLogicError) as raised:
                achievement_service.list_my_achievements({"id": 123})

        self.assertEqual(raised.exception.status_code, 500)

    def test_database_outage_propagates_as_an_error_not_empty_data(self):
        db = FakeSupabase(student_rows=None, failure=RuntimeError("database unavailable"))

        with patch.object(achievement_service, "get_supabase", return_value=db):
            with self.assertRaisesRegex(RuntimeError, "database unavailable"):
                achievement_service.list_my_achievements({"id": 123})

    def test_get_endpoint_returns_200_and_empty_array_for_student_with_no_rows(self):
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_current_user] = lambda: {"id": 123, "role": {"name": "student"}}
        db = FakeSupabase(student_rows=[{"id": 41}], achievement_rows=[])

        with patch.object(achievement_service, "get_supabase", return_value=db):
            response = TestClient(app).get("/api/achievements/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_get_endpoint_requires_authentication(self):
        app = FastAPI()
        app.include_router(router)

        response = TestClient(app).get("/api/achievements/")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json().get("detail"), "Not authenticated")

    def test_get_endpoint_rejects_non_student_role(self):
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_current_user] = lambda: {"id": 123, "role": {"name": "admin"}}

        response = TestClient(app).get("/api/achievements/")

        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()

