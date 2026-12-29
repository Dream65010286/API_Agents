import httpx

BASE_URL = "http://127.0.0.1:8001"


def test_customer_health():
    response = httpx.get(f"{BASE_URL}/health")

    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


def test_get_existing_customer():
    response = httpx.get(f"{BASE_URL}/customers/C001")

    assert response.status_code == 200

    data = response.json()

    assert data["customer_id"] == "C001"
    assert data["name"] == "Alice Johnson"
    assert data["email"] == "alice@example.com"


def test_get_unknown_customer():
    response = httpx.get(f"{BASE_URL}/customers/C999")

    assert response.status_code == 404

    data = response.json()

    assert data["detail"]["error"] == "CUSTOMER_NOT_FOUND"
    assert "C999" in data["detail"]["message"]


def test_invalid_customer_id_is_rejected_with_400():
    response = httpx.get(f"{BASE_URL}/customers/abc")

    assert response.status_code == 400
    assert response.json()["detail"]["error"] == "INVALID_CUSTOMER_ID"


def test_service_generates_correlation_id_when_missing():
    response = httpx.get(f"{BASE_URL}/customers/C001")

    assert response.headers["X-Correlation-ID"] != "missing"
    assert len(response.headers["X-Correlation-ID"]) >= 16


def test_not_ready_while_database_is_down(stopped_service):
    assert httpx.get(f"{BASE_URL}/ready").status_code == 200

    with stopped_service("customer-db"):
        response = httpx.get(f"{BASE_URL}/ready", timeout=10.0)
        assert response.status_code == 503
        assert response.json()["detail"]["error"] == "DATABASE_UNAVAILABLE"

        # Liveness is independent of the database.
        assert httpx.get(f"{BASE_URL}/health").status_code == 200
