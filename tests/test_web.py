import re

import httpx
from conftest import API_KEY

WEB_URL = "http://127.0.0.1:8080"
QUERY = {"query": "What is the status of order O1001?"}


def test_web_page_does_not_contain_the_api_key():
    page = httpx.get(f"{WEB_URL}/")
    assert page.status_code == 200

    scripts = re.findall(r'src="(/assets/[^"]+\.js)"', page.text)
    assert scripts
    for text in [page.text, *(httpx.get(WEB_URL + s).text for s in scripts)]:
        assert API_KEY not in text


def test_web_proxy_returns_the_trace():
    response = httpx.post(f"{WEB_URL}/api/agent/query", json=QUERY, timeout=10.0)

    assert response.status_code == 200
    steps = [(h["step"], h["agent"], h["status"]) for h in response.json()["trace"]]
    assert steps == [("discover", "order-agent", 200), ("delegate", "order-agent", 200)]
    assert response.json()["trace"][1]["gateway"]["status"] == 200


def test_trace_is_returned_when_the_order_does_not_exist():
    response = httpx.post(
        f"{WEB_URL}/api/agent/query",
        json={"query": "What is the status of order O9999?"},
        timeout=10.0,
    )

    assert response.status_code == 404
    detail = response.json()["detail"]
    assert detail["trace"][-1]["gateway"]["status"] == 404
    assert detail["correlation_id"]


def test_trace_shows_an_agent_that_is_down(stopped_service):
    with stopped_service("order-agent"):
        response = httpx.post(f"{WEB_URL}/api/agent/query", json=QUERY, timeout=10.0)

    assert response.status_code == 502
    trace = response.json()["detail"]["trace"]
    assert [(h["step"], h["status"]) for h in trace] == [("discover", 0)]


def test_web_proxy_exposes_only_the_agent_endpoint():
    assert httpx.get(f"{WEB_URL}/api/customers/C001").status_code == 404
