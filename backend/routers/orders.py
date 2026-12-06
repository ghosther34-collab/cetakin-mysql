"""Rute pesanan pelanggan: harga, buat (upload multipart), daftar, detail, bayar, unduh berkas."""

import json
import random
import string
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from lib.auth import get_current_user
from lib.db import execute, fetch_one
from lib.orders_repo import get_order_out, get_order_row, list_orders_out
from lib.pricing import (
    DELIVERY_METHODS,
    FINISHINGS,
    PAPER_SIZES,
    PAPER_TYPES,
    PAYMENT_METHODS,
    PRINT_MODES,
    STATUS_FLOW,
    STATUS_LABELS,
    STORE,
    calc_price,
)
from models.models import OrderCreateIn, OrderOut, PricingOut

router = APIRouter(tags=["orders"])

UPLOAD_DIR = Path(__file__).resolve().parent.parent / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)
MAX_BYTES = 20 * 1024 * 1024  # 20 MB
ALLOWED_EXTENSIONS = {".pdf", ".doc", ".docx"}


def now_utc() -> datetime:
    """MySQL DATETIME tidak menyimpan zona waktu — simpan sebagai UTC naif."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


@router.get("/pricing", response_model=PricingOut)
async def get_pricing():
    return PricingOut(
        paper_sizes=PAPER_SIZES,
        paper_types=PAPER_TYPES,
        print_modes=PRINT_MODES,
        finishings=FINISHINGS,
        delivery_methods=DELIVERY_METHODS,
        payment_methods=PAYMENT_METHODS,
        statuses=STATUS_FLOW,
        status_labels=STATUS_LABELS,
        store=STORE,
    )


async def new_code() -> str:
    while True:
        code = "CTK-" + "".join(random.choices(string.ascii_uppercase + string.digits, k=4))
        if not await fetch_one("SELECT id FROM orders WHERE code = %s", (code,)):
            return code


@router.post("/orders", response_model=OrderOut)
async def create_order(
    payload: str = Form(...),
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    try:
        data = OrderCreateIn(**json.loads(payload))
    except Exception:
        raise HTTPException(status_code=422, detail="Data pesanan tidak valid")

    filename = file.filename or "berkas"
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Format file harus PDF atau DOC/DOCX")
    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="File kosong")
    if len(content) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="Ukuran file maksimal 20 MB")

    if data.delivery_method in ("COURIER_INSTANT", "COURIER_EXPEDITION") and not (data.address or "").strip():
        raise HTTPException(status_code=400, detail="Alamat pengiriman wajib diisi")

    order_id = str(uuid.uuid4())
    stored_name = f"{order_id}{ext}"
    (UPLOAD_DIR / stored_name).write_bytes(content)

    specs = data.specs.model_dump()
    price = calc_price(specs, data.delivery_method)
    now = now_utc()
    status = "MENUNGGU_PEMBAYARAN" if data.payment_method == "ONLINE" else "ANTREAN_CETAK"

    await execute(
        """
        INSERT INTO orders (
            id, code, user_id, user_name, user_phone, status, payment_method, payment_status,
            file_name, file_stored, file_size,
            paper_size, paper_type, print_mode, finishing, copies, pages,
            delivery_method, address, notes,
            subtotal, finishing_price, delivery_price, total, created_at, updated_at
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, 'UNPAID', %s, %s, %s, %s, %s, %s, %s, %s, %s,
                  %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            order_id,
            await new_code(),
            user["id"],
            user["name"],
            user["phone"],
            status,
            data.payment_method,
            filename,
            stored_name,
            len(content),
            specs["paper_size"],
            specs["paper_type"],
            specs["print_mode"],
            specs["finishing"],
            specs["copies"],
            specs["pages"],
            data.delivery_method,
            (data.address or "").strip() or None,
            (data.notes or "").strip() or None,
            price["subtotal"],
            price["finishing_price"],
            price["delivery_price"],
            price["total"],
            now,
            now,
        ),
    )
    await execute(
        "INSERT INTO order_history (order_id, status, at) VALUES (%s, %s, %s)",
        (order_id, status, now),
    )
    return await get_order_out(order_id)


@router.get("/orders", response_model=list[OrderOut])
async def list_orders(user: dict = Depends(get_current_user)):
    return await list_orders_out("WHERE user_id = %s", (user["id"],))


@router.get("/orders/{order_id}", response_model=OrderOut)
async def get_order(order_id: str, user: dict = Depends(get_current_user)):
    order = await get_order_row(order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan")
    if order["user_id"] != user["id"] and user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Tidak punya akses ke pesanan ini")
    return await get_order_out(order_id)


@router.post("/orders/{order_id}/pay", response_model=OrderOut)
async def pay_order(order_id: str, user: dict = Depends(get_current_user)):
    order = await get_order_row(order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan")
    if order["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Tidak punya akses ke pesanan ini")
    if order["payment_method"] != "ONLINE":
        raise HTTPException(status_code=400, detail="Pesanan ini menggunakan metode COD")
    if order["payment_status"] == "PAID":
        raise HTTPException(status_code=400, detail="Pesanan ini sudah dibayar")
    now = now_utc()
    await execute(
        "UPDATE orders SET payment_status = 'PAID', status = 'ANTREAN_CETAK', updated_at = %s WHERE id = %s",
        (now, order_id),
    )
    await execute(
        "INSERT INTO order_history (order_id, status, at) VALUES (%s, 'ANTREAN_CETAK', %s)",
        (order_id, now),
    )
    return await get_order_out(order_id)


@router.get("/files/{order_id}")
async def get_file(order_id: str, user: dict = Depends(get_current_user)):
    order = await get_order_row(order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Pesanan tidak ditemukan")
    if order["user_id"] != user["id"] and user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Tidak punya akses ke file ini")
    path = UPLOAD_DIR / order["file_stored"]
    if not path.exists():
        raise HTTPException(status_code=404, detail="File tidak ditemukan")
    return FileResponse(path, filename=order["file_name"])
