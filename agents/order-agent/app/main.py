import logging
import os
import time
import uuid

import httpx
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)

logger = logging.getLogger("order-agent")

app = FastAPI(
    title="Partilon Order Agent",
    version="1.0.0",
    description="A2A Order Agent for order information",
)

APISIX_URL = os.getenv("APISIX_URL", "http://apisix:9080")
API_KEY = os.environ["API_KEY"]


def elapsed_ms(started: float) -> float:
    return round((time.perf_counter() - started) * 1000, 1)


class A2ATask(BaseModel):
    task_id: str
    action: str
    customer_id: str | None = None
    order_id: str | None = None


@app.middleware("http")
async def report_upstream(request, call_next):
    """Tell the caller how the call back through the gateway went, also on errors."""
    response = await call_next(request)
    upstream = getattr(request.state, "upstream", None)
    if upstream:
        response.headers["X-Upstream-Status"] = str(upstream["status"])
        response.headers["X-Upstream-Ms"] = str(upstream["ms"])
    return response


@app.get("/health")
async def health():
    return {"status": "healthy"}


@app.get("/.well-known/agent.json")
async def agent_card():
    return {
        "name": "order-agent",
        "description": "Provides order information",
        "capabilities": [
            {
                "name": "get_order",
                "description": "Retrieve an order by order ID",
            },
            {
                "name": "get_latest_order",
                "description": "Retrieve the latest order for a customer",
            },
        ],
        "protocol": "http-json-a2a",
    }


@app.post("/a2a/tasks")
async def execute_task(
    task: A2ATask,
    request: Request,
):
    correlation_id = (request.headers.get("X-Correlation-ID") or uuid.uuid4().hex)

    logger.info(
        "A2A task received | task_id=%s | action=%s | customer_id=%s | order_id=%s | correlation_id=%s",
        task.task_id,
        task.action,
        task.customer_id,
        task.order_id,
        correlation_id,
    )

    if task.action == "get_order":
        if not task.order_id:
            raise HTTPException(
                status_code=400,
                detail={
                    "error": "ORDER_ID_REQUIRED",
                    "message": "order_id is required for get_order",
                },
            )

        path = f"/api/orders/{task.order_id}"

    elif task.action == "get_latest_order":
        if not task.customer_id:
            raise HTTPException(
                status_code=400,
                detail={
                    "error": "CUSTOMER_ID_REQUIRED",
                    "message": "customer_id is required for get_latest_order",
                },
            )

        path = f"/api/customers/{task.customer_id}/orders"

    else:
        raise HTTPException(
            status_code=400,
            detail={
                "error": "UNSUPPORTED_ACTION",
                "message": f"Order Agent does not support action '{task.action}'",
            },
        )

    started = time.perf_counter()
    request.state.upstream = {"status": 0, "ms": 0}  # 0: no HTTP response

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(
                f"{APISIX_URL}{path}",
                headers={
                    "apikey": API_KEY,
                    "X-Correlation-ID": correlation_id,
                },
            )

        request.state.upstream = {
            "status": response.status_code,
            "ms": elapsed_ms(started),
        }

        logger.info(
            "Order API response | status=%s | task_id=%s | correlation_id=%s",
            response.status_code,
            task.task_id,
            correlation_id,
        )

    except httpx.TimeoutException:
        request.state.upstream["ms"] = elapsed_ms(started)
        raise HTTPException(
            status_code=504,
            detail={
                "error": "ORDER_API_TIMEOUT",
                "message": "Order API request timed out",
            },
        )

    except httpx.RequestError as exc:
        request.state.upstream["ms"] = elapsed_ms(started)
        logger.error(
            "Order API request error | error=%s | task_id=%s | correlation_id=%s",
            str(exc),
            task.task_id,
            correlation_id,
        )
        raise HTTPException(
            status_code=502,
            detail={
                "error": "ORDER_API_UNAVAILABLE",
                "message": "Order API is unavailable",
            },
        )

    if response.status_code == 404:
        raise HTTPException(
            status_code=404,
            detail={
                "error": "ORDER_NOT_FOUND",
                "message": "Order data was not found",
            },
        )

    if response.status_code == 429:
        raise HTTPException(
            status_code=429,
            detail={
                "error": "ORDER_API_RATE_LIMITED",
                "message": "Order API rate limit was exceeded",
            },
        )

    if response.status_code >= 400:
        raise HTTPException(
            status_code=502,
            detail={
                "error": "ORDER_API_ERROR",
                "message": "Order API request failed",
            },
        )

    data = response.json()

    if task.action == "get_latest_order":
        result = data[0] if data else None

        if result is None:
            raise HTTPException(
                status_code=404,
                detail={
                    "error": "LATEST_ORDER_NOT_FOUND",
                    "message": (
                        f"No orders were found for customer {task.customer_id}"
                    ),
                },
            )
    else:
        result = data

    logger.info(
        "A2A task completed | task_id=%s | action=%s | correlation_id=%s",
        task.task_id,
        task.action,
        correlation_id,
    )

    return {
        "task_id": task.task_id,
        "status": "completed",
        "agent": "order-agent",
        "action": task.action,
        "result": result,
        "correlation_id": correlation_id,
    }
