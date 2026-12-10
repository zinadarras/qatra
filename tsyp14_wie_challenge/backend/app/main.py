"""API Qatra — Smart Distillation & Women Market Access."""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import config, models_enquete, models_sol  # noqa: F401  (tables de l'enquête Kobo et du verger)
from .db import Base, SessionLocal, engine
from .routers import atelier, boutique, collecte, public, voix
from .seed import seed
from .services import mqtt_worker

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Prototype : création directe des tables. Passer à Alembic avant la phase 2 si le schéma bouge.
    Base.metadata.create_all(engine)
    if config.SEED_DEMO:
        with SessionLocal() as db:
            seed(db)
    if config.MQTT_ENABLED:
        mqtt_worker.worker = mqtt_worker.MqttWorker()
        mqtt_worker.worker.start()
    yield
    if mqtt_worker.worker:
        mqtt_worker.worker.stop()


app = FastAPI(title="Qatra API", version="0.1.0", lifespan=lifespan,
              description="Smart Distillation & Women Market Access — TSYP14 WIE")
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS, allow_methods=["*"],
                   allow_headers=["*"])

app.include_router(atelier.router)
app.include_router(boutique.atelier)
app.include_router(public.router)
app.include_router(boutique.public)
app.include_router(voix.router)
app.include_router(collecte.router)


@app.get("/produits", tags=["public"])
def produits():
    return config.PRODUITS


@app.get("/health", tags=["système"])
def health():
    return {"ok": True, "mqtt": mqtt_worker.worker is not None and mqtt_worker.worker.client.is_connected()}
