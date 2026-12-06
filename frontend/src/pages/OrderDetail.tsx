import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Download,
  Loader2,
  MessageCircle,
  Wallet,
} from "lucide-react";

import { apiGet, apiPost } from "@/lib/api";
import {
  apiErrorMessage,
  formatBytes,
  formatDateTime,
  formatRp,
  STATUS_BADGE_CLASS,
  STATUS_LABELS,
  waLink,
} from "@/lib/format";
import {
  DELIVERY_LABELS,
  FINISHINGS,
  FINISHING_LABELS,
  PAPER_SIZE_LABELS,
  PAPER_TYPE_LABELS,
  PRINT_MODE_LABELS,
  STATUS_FLOW,
  STORE,
} from "@/lib/pricing";
import type { Order, OrderStatus } from "@/lib/types";
import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

function Timeline({ order }: { order: Order }) {
  // COD orders never pass through MENUNGGU_PEMBAYARAN — hide that step for them.
  const flow =
    order.payment_method === "COD"
      ? STATUS_FLOW.filter((s) => s !== "MENUNGGU_PEMBAYARAN")
      : STATUS_FLOW;
  const currentIdx = flow.indexOf(order.status);
  return (
    <ol className="space-y-4" data-testid="order-timeline">
      {flow.map((status, i) => {
        const done = i < currentIdx;
        const current = i === currentIdx;
        return (
          <li key={status} className="flex gap-3">
            <div className="flex flex-col items-center">
              {done ? (
                <CheckCircle2 className="size-5 text-primary" />
              ) : (
                <Circle
                  className={cn("size-5", current ? "text-primary" : "text-muted-foreground/40")}
                  fill={current ? "currentColor" : "none"}
                  fillOpacity={0.3}
                />
              )}
              {i < flow.length - 1 && (
                <span
                  className={cn("mt-1 w-px flex-1", done ? "bg-primary/60" : "bg-border")}
                  aria-hidden
                />
              )}
            </div>
            <div className={cn("pb-4", !done && !current && "opacity-60")}>
              <p
                className={cn("font-medium", current && "text-primary")}
                data-testid={`timeline-step-${status}`}
              >
                {STATUS_LABELS[status as OrderStatus]}
              </p>
              {done || current ? (
                <p className="text-xs text-muted-foreground">
                  {done ? "Sudah dilewati" : `Posisi saat ini • ${formatDateTime(order.updated_at)}`}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();

  const {
    data: order,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["order", id],
    queryFn: () => apiGet<Order>(`/orders/${id}`),
    enabled: !!id,
  });

  const payMutation = useMutation({
    mutationFn: () => apiPost<Order>(`/orders/${id}/pay`),
    onSuccess: (updated) => {
      queryClient.setQueryData(["order", id], updated);
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Pembayaran simulasi berhasil! Pesanan masuk antrean cetak.");
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-16">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-secondary/60" />
        ))}
      </div>
    );
  }

  if (isError || !order) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16">
        <Card>
          <CardHeader>
            <CardTitle>Pesanan tidak dapat dimuat</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-muted-foreground">
              Pesanan tidak ditemukan atau kamu tidak punya akses. Coba buka dari daftar pesanan.
            </p>
            <Link to="/orders" className={buttonVariants({ variant: "outline" })} data-testid="detail-back-to-orders">
              Lihat Pesanan Saya
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const needsPay = order.payment_method === "ONLINE" && order.payment_status === "UNPAID";

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <Link
        to="/orders"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        data-testid="detail-back-link"
      >
        <ArrowLeft className="size-4" /> Kembali ke daftar
      </Link>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-mono text-3xl font-bold tracking-tight" data-testid="detail-code">
            {order.code}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Dibuat {formatDateTime(order.created_at)}
          </p>
        </div>
        <Badge
          variant="outline"
          className={cn("px-3 py-1", STATUS_BADGE_CLASS[order.status])}
          data-testid="detail-status-badge"
        >
          {STATUS_LABELS[order.status]}
        </Badge>
      </div>

      <div className="grid items-start gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Status Pesanan</CardTitle>
          </CardHeader>
          <CardContent>
            <Timeline order={order} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Pembayaran</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">
                  {order.payment_method === "ONLINE" ? "Bayar Online (Simulasi QRIS)" : "COD — Bayar di Tempat"}
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    order.payment_status === "PAID"
                      ? "border-[#059669]/40 bg-[#064E3B] text-[#6EE7B7]"
                      : "border-[#B45309]/40 bg-[#78350F] text-[#FDE68A]",
                  )}
                  data-testid="detail-payment-badge"
                >
                  {order.payment_status === "PAID" ? "Lunas" : "Belum Dibayar"}
                </Badge>
              </div>
              <div className="flex items-center justify-between text-lg font-bold">
                <span>Total</span>
                <span className="text-primary" data-testid="detail-total">
                  {formatRp(order.total)}
                </span>
              </div>
              {needsPay && (
                <button
                  type="button"
                  className={cn(buttonVariants({}), "w-full")}
                  onClick={() => payMutation.mutate()}
                  disabled={payMutation.isPending}
                  data-testid="pay-now-button"
                >
                  {payMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Wallet className="size-4" />}
                  Bayar Sekarang — Simulasi QRIS
                </button>
              )}
              {order.payment_method === "COD" && (
                <p className="text-sm text-muted-foreground">
                  Siapkan uang tunai saat pesanan diambil atau diantar ke alamatmu.
                </p>
              )}
              <a
                href={waLink(
                  STORE.whatsapp,
                  `Halo Admin Cetakin! Saya sudah membuat pesanan ${order.code} total ${formatRp(order.total)}. Mohon diproses ya.`,
                )}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonVariants({ variant: "outline" }), "w-full")}
                data-testid="detail-whatsapp-button"
              >
                <MessageCircle className="size-4" /> Konfirmasi via WhatsApp
              </a>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Rincian Cetak</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm" data-testid="detail-specs-list">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Berkas</dt>
                  <dd className="max-w-[60%] truncate text-right" data-testid="detail-file-name">
                    {order.file_name} ({formatBytes(order.file_size)})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Ukuran / Kertas</dt>
                  <dd>
                    {PAPER_SIZE_LABELS[order.specs.paper_size]} •{" "}
                    {PAPER_TYPE_LABELS[order.specs.paper_type]}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Mode</dt>
                  <dd>{PRINT_MODE_LABELS[order.specs.print_mode]}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Jilid</dt>
                  <dd>{FINISHING_LABELS[order.specs.finishing]}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Halaman × Salinan</dt>
                  <dd data-testid="detail-pages-copies">
                    {order.specs.pages} × {order.specs.copies}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Cetak ({order.specs.pages} × {order.specs.copies})</dt>
                  <dd data-testid="detail-subtotal">{formatRp(order.subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Jilid / Finishing</dt>
                  <dd>{formatRp(order.finishing_price)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">
                    {DELIVERY_LABELS[order.delivery_method]}
                  </dt>
                  <dd>{formatRp(order.delivery_price)}</dd>
                </div>
                {order.address && (
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Alamat</dt>
                    <dd className="max-w-[60%] text-right">{order.address}</dd>
                  </div>
                )}
                {order.notes && (
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Catatan</dt>
                    <dd className="max-w-[60%] text-right">{order.notes}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
                  <dt>Total</dt>
                  <dd className="text-primary">{formatRp(order.total)}</dd>
                </div>
              </dl>
              <a
                href={order.file_url}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-4")}
                download={order.file_name}
                data-testid="detail-download-file"
              >
                <Download className="size-4" /> Unduh Berkas
              </a>
              <p className="mt-3 text-xs text-muted-foreground">
                Estimasi proses {FINISHINGS[order.specs.finishing].eta_hours} jam setelah pembayaran.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
