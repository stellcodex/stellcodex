from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest
from fastapi import HTTPException

from app.api.v1.routes import stell_ai as routes
from app.security.deps import Principal


USER_ID = "00000000-0000-0000-0000-000000000111"
LEGACY_ID = "00000000-0000-0000-0000-000000000222"
FILE_ID = f"scx_{LEGACY_ID}"
OTHER_ID = "scx_00000000-0000-0000-0000-000000000333"
TENANT_ID = 42
MEMBER = Principal(typ="user", user_id=USER_ID, role="member")


@pytest.fixture
def scenario():
    row = SimpleNamespace(file_id=LEGACY_ID, tenant_id=TENANT_ID, owner_user_id=USER_ID)
    analysis = {"file_id": FILE_ID, "status": "ready", "geometry": {"part_count": 2}}
    schema = {"openapi": "3.1.0", "paths": {"/analyze": {"post": {}}, "/health": {"get": {}}}}

    def canonical_runtime(*, path, **kwargs):
        if path == "/openapi.json":
            return schema
        if path == "/analyze":
            return analysis
        raise HTTPException(status_code=404, detail="Not Found")

    with (
        patch.object(routes, "get_file_by_identifier", return_value=row) as lookup,
        patch.object(routes, "proxy_stell_ai", side_effect=canonical_runtime) as proxy,
    ):
        yield SimpleNamespace(db=Mock(), lookup=lookup, proxy=proxy, row=row, analysis=analysis, schema=schema)


def test_legacy_get_uses_runtime_post_and_canonical_identity(scenario):
    result = routes.file_analysis(LEGACY_ID, db=scenario.db, principal=MEMBER)
    scenario.lookup.assert_called_once_with(scenario.db, LEGACY_ID)
    scenario.proxy.assert_called_once_with(
        path="/analyze",
        method="POST",
        payload={
            "file_id": FILE_ID,
            "include_web_context": False,
            "web_query": None,
            "tenant_id": TENANT_ID,
        },
        timeout=30,
    )
    assert result == scenario.analysis


def test_post_and_legacy_agent_return_the_actual_analysis(scenario):
    result = routes.analyze(routes.AnalyzeIn(file_id=FILE_ID), scenario.db, MEMBER)
    assert result == scenario.analysis
    agent = routes.run_agent(
        routes.AgentRunIn(agent_id=routes.DATA_ANALYSIS_AGENT, file_id=LEGACY_ID),
        scenario.db,
        MEMBER,
    )
    assert agent == {
        "status": "ok",
        "agent_id": "data_analysis_agent",
        "file_id": FILE_ID,
        "result": scenario.analysis,
    }
    assert [call.kwargs["path"] for call in scenario.proxy.call_args_list] == [
        "/analyze", "/agents/run", "/openapi.json", "/analyze",
    ]


@pytest.mark.parametrize("owner", ["00000000-0000-0000-0000-000000000444", None])
def test_non_owner_cannot_proxy_an_analysis(scenario, owner):
    scenario.row.owner_user_id = owner
    with pytest.raises(HTTPException) as err:
        routes.run_agent(routes.AgentRunIn(agent_id=routes.DATA_ANALYSIS_AGENT, file_id=FILE_ID), scenario.db, MEMBER)
    assert err.value.status_code == 403
    scenario.proxy.assert_not_called()


def test_missing_file_does_not_become_a_runtime_call(scenario):
    scenario.lookup.return_value = None
    with pytest.raises(HTTPException) as err:
        routes.file_analysis(FILE_ID, db=scenario.db, principal=MEMBER)
    assert err.value.status_code == 404
    scenario.proxy.assert_not_called()


@pytest.mark.parametrize("reported_id", [None, "invalid", OTHER_ID])
def test_missing_or_wrong_analysis_identity_is_bad_gateway(scenario, reported_id):
    scenario.analysis["file_id"] = reported_id
    with pytest.raises(HTTPException) as err:
        routes.file_analysis(FILE_ID, db=scenario.db, principal=MEMBER)
    assert err.value.status_code == 502


def test_runtime_failure_is_not_misreported_as_agent_success(scenario):
    scenario.proxy.side_effect = HTTPException(status_code=503, detail="Internal service unavailable")
    with pytest.raises(HTTPException) as err:
        routes.run_agent(routes.AgentRunIn(agent_id=routes.DATA_ANALYSIS_AGENT, file_id=FILE_ID), scenario.db, MEMBER)
    assert err.value.status_code == 503


@pytest.mark.parametrize("query", [None, "", "   "])
def test_web_opt_in_without_explicit_query_never_contacts_runtime(scenario, query):
    with pytest.raises(HTTPException) as err:
        routes.file_analysis(FILE_ID, True, query, scenario.db, MEMBER)
    assert err.value.status_code == 422
    scenario.proxy.assert_not_called()


def test_only_opted_in_external_query_is_forwarded(scenario):
    routes.file_analysis(FILE_ID, False, "ignore", scenario.db, MEMBER)
    assert scenario.proxy.call_args.kwargs["payload"]["web_query"] is None
    routes.file_analysis(FILE_ID, True, "  draft angle  ", scenario.db, MEMBER)
    assert scenario.proxy.call_args.kwargs["payload"]["web_query"] == "draft angle"


def test_confirmed_missing_functions_are_explicit(scenario):
    unsupported = [
        (routes.knowledge_search, routes.KnowledgeSearchIn(query="test", file_id=FILE_ID)),
        (routes.knowledge_query, routes.KnowledgeSearchIn(query="test", file_id=FILE_ID)),
        (routes.knowledge_ingest, routes.KnowledgeIngestIn(file_id=FILE_ID)),
        (routes.chat, routes.ChatIn(message="test", file_id=FILE_ID)),
        (routes.tools_execute, routes.ToolExecuteIn(
            tool_name="test", permission_scope="test", arguments={"file_id": FILE_ID},
        )),
    ]
    for endpoint, data in unsupported:
        with pytest.raises(HTTPException) as err:
            endpoint(data, scenario.db, MEMBER)
        assert err.value.status_code == 501
        assert err.value.detail["code"] == "STELL_AI_FEATURE_UNAVAILABLE"
    with pytest.raises(HTTPException) as err:
        routes.run_agent(routes.AgentRunIn(agent_id="unknown", file_id=FILE_ID), scenario.db, MEMBER)
    assert err.value.status_code == 501


def test_alternate_runtime_success_unchanged(scenario):
    result = {"items": [{"title": "Authorized production note"}]}
    scenario.proxy.side_effect = None
    scenario.proxy.return_value = result
    assert routes.knowledge_search(
        routes.KnowledgeSearchIn(query="draft", file_id=LEGACY_ID), scenario.db, MEMBER,
    ) == result
    scenario.proxy.assert_called_once_with(
        path="/knowledge/search",
        method="POST",
        payload={
            "file_id": FILE_ID, "tenant_id": TENANT_ID, "query": "draft", "max_results": 5, "session_id": None,
        },
    )


def test_native_agent_success_is_not_replaced_by_backend_analysis(scenario):
    native_result = {"status": "ok", "result": {"native": True}}
    scenario.proxy.side_effect = None
    scenario.proxy.return_value = native_result
    assert routes.run_agent(
        routes.AgentRunIn(agent_id=routes.DATA_ANALYSIS_AGENT, file_id=FILE_ID), scenario.db, MEMBER,
    ) == native_result
    assert scenario.proxy.call_count == 1
    assert scenario.proxy.call_args.kwargs["path"] == "/agents/run"


@pytest.mark.parametrize("schema", [
    None,
    {"openapi": "3.1.0", "paths": {"/chat/{id}": {"get": {}}}},
])
def test_resource_not_found_and_unknown_route_stay_404(scenario, schema):
    resource_error = HTTPException(status_code=404, detail="Not Found")

    def respond(*, path, **kwargs):
        if path == "/openapi.json" and schema is not None:
            return schema
        raise resource_error

    scenario.proxy.side_effect = respond
    with patch.object(routes, "ensure_owner_tenant_id", return_value=TENANT_ID):
        with pytest.raises(HTTPException) as err:
            routes.get_chat_session("missing-session", scenario.db, MEMBER)
    assert err.value is resource_error


def test_explicit_resource_404_is_not_subject_to_route_discovery(scenario):
    resource_error = HTTPException(status_code=404, detail="File not found")
    scenario.proxy.side_effect = resource_error
    with pytest.raises(HTTPException) as err:
        routes.file_analysis(FILE_ID, db=scenario.db, principal=MEMBER)
    assert err.value is resource_error
    assert scenario.proxy.call_count == 1


def test_alternate_legacy_analysis_get_survives_missing_post(scenario):
    def respond(*, path, **kwargs):
        if path == "/openapi.json":
            return {"openapi": "3.1.0", "paths": {"/analysis/{file_id}": {"get": {}}}}
        if path == f"/analysis/{FILE_ID}":
            return scenario.analysis
        raise HTTPException(status_code=404, detail="Not Found")

    scenario.proxy.side_effect = respond
    assert routes.file_analysis(FILE_ID, db=scenario.db, principal=MEMBER) == scenario.analysis
    assert scenario.proxy.call_args.kwargs["query"]["tenant_id"] == TENANT_ID
