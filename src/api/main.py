"""
Predicta Semiconductor Test Analytics Prototype — FastAPI Application
File: src/api/main.py

Production-grade FastAPI REST API server exposing:
  - GET /api/health
  - POST /api/predict (with live telemetry persistence)
  - POST /api/predict/batch (with live telemetry persistence)
  - GET /api/dashboard/summary (dynamic real-time aggregation)
  - GET /api/dashboard/recent (live prediction event stream)
  - GET /api/dashboard/equipment (per-equipment failure rates)
  - GET /api/dashboard/risk (authoritative 4-tier risk distribution)
"""

from typing import List, Union
import json
from pathlib import Path
import subprocess
from threading import BoundedSemaphore
import os
from fastapi import FastAPI, HTTPException, Request, status, Depends, Header
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.api.inference_service import inference_service
from src.api.telemetry_store import telemetry_store
from src.api.schemas import BatchPredictionRequest, TelemetryRecordInput

app = FastAPI(
    title="Predicta Semiconductor Test Analytics ML API",
    description="Production-safe REST API for semiconductor PASS/FAIL defect screening, anomaly detection, and yield optimization.",
    version="4.0.0_authoritative"
)

# CORS configuration
_allowed_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "https://predicta-26-pi.vercel.app,https://predicta-26.vercel.app,http://localhost:3000,http://localhost:8000").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key", "X-Trace-ID"],
)


def verify_api_auth(
    authorization: Union[str, None] = Header(None),
    x_api_key: Union[str, None] = Header(None)
):
    """Enforces authentication dependency on protected prediction routes."""
    valid_keys = {
        os.getenv("OPERATOR_API_KEY", os.getenv("PREDICTA_OPERATOR_KEY", "predicta_op_key_2026")),
        os.getenv("ADMIN_API_KEY", os.getenv("PREDICTA_ADMIN_KEY", "predicta_admin_key_2026")),
        os.getenv("DEMO_API_KEY", os.getenv("PREDICTA_DEMO_KEY", "predicta_demo_key_2026")),
    }
    valid_keys = {k.strip() for k in valid_keys if k and k.strip()}

    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization[7:].strip()
    elif x_api_key:
        token = x_api_key.strip()

    if not token or token not in valid_keys:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="UNAUTHORIZED: Missing or invalid authentication credentials supplied in request headers."
        )


@app.get("/api/health")
async def health_check():
    """Health check endpoint exposing authoritative model status and operating threshold."""
    return {
        "status": "ok",
        "model": "predicta_xgboost_model",
        "version": "4.0.0_authoritative",
        "threshold": inference_service.operating_threshold,
        "telemetry_events_recorded": len(telemetry_store.events),
    }


@app.get("/api/dashboard/summary")
async def get_dashboard_summary():
    """Returns dynamic aggregate dashboard summary metrics from live telemetry store."""
    return telemetry_store.get_summary(operating_threshold=inference_service.operating_threshold)


@app.get("/api/dashboard/recent")
async def get_dashboard_recent(limit: int = 50):
    """Returns live recent prediction runs in reverse chronological order."""
    return telemetry_store.get_recent(limit=min(limit, 200))


@app.get("/api/dashboard/equipment")
async def get_dashboard_equipment():
    """Returns dynamic per-equipment distribution and failure rate metrics."""
    return telemetry_store.get_equipment_metrics()


@app.get("/api/dashboard/risk")
async def get_dashboard_risk():
    """Returns dynamic count of prediction runs across the 4-tier risk taxonomy."""
    return telemetry_store.get_risk_distribution()


@app.post("/api/predict", dependencies=[Depends(verify_api_auth)])
async def predict_single(record: TelemetryRecordInput):
    """Single semiconductor measurement prediction endpoint with strict schema validation."""
    try:
        record_dict = record.model_dump(exclude_none=True)
        result = inference_service.predict_single(record_dict)
        telemetry_store.record_event(record_dict, result)
        return result
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err)
        )
    except Exception as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal prediction error: {str(err)}"
        )


_screening_workers = BoundedSemaphore(4)


@app.post("/api/screening/lot", dependencies=[Depends(verify_api_auth)])
def screen_early_lot(payload: dict):
    """Use the same versioned scorer as the deployed Node endpoint."""
    rows = payload.get("records")
    if not isinstance(rows, list) or not 1 <= len(rows) <= 1000:
        raise HTTPException(status_code=400, detail="Supply 1 to 1000 components per upload")
    try:
        body = json.dumps(payload, allow_nan=False).encode()
    except ValueError as err:
        raise HTTPException(status_code=400, detail="Non-finite measurement") from err
    if len(body) > 1024 * 1024:
        raise HTTPException(status_code=413, detail="Lot payload exceeds 1 MB")
    if not _screening_workers.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="Lot screening is busy, retry shortly")
    try:
        result = subprocess.run(
            ["node", str(Path(__file__).with_name("early_screening.js"))], input=body,
            capture_output=True, timeout=10, check=False,
        )
        if result.returncode == 2:
            raise HTTPException(status_code=400, detail=result.stderr.decode().strip())
        if result.returncode != 0:
            raise HTTPException(status_code=503, detail="Early screening service unavailable")
        return json.loads(result.stdout)
    except (OSError, subprocess.TimeoutExpired) as err:
        raise HTTPException(status_code=503, detail="Early screening requires the Node runtime") from err
    finally:
        _screening_workers.release()


@app.post("/api/predict/batch", dependencies=[Depends(verify_api_auth)])
async def predict_batch(payload: Union[List[TelemetryRecordInput], BatchPredictionRequest]):
    """Batch prediction endpoint with strict per-record schema validation."""
    try:
        records = payload.records if isinstance(payload, BatchPredictionRequest) else payload
        batch_list = [record.model_dump(exclude_none=True) for record in records]
        result = inference_service.predict_batch(batch_list)
        telemetry_store.record_batch(batch_list, result["results"])
        return result
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err)
        )
    except Exception as err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Internal batch prediction error: {str(err)}"
        )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """Custom HTTP 400 error handler for malformed requests."""
    return JSONResponse(
        status_code=status.HTTP_400_BAD_REQUEST,
        content={"detail": f"Invalid request body format: {str(exc)}"}
    )
