import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Copy, Download, Link, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { billing } from "@/lib/billing";
import type { Sale } from "@/lib/contracts";
import { formatDateTimeAR } from "@/lib/formatters";
import {
  invoiceWhatsAppMessage,
  invoiceWhatsAppUrl,
  shareableInvoice,
} from "@/lib/invoice-whatsapp";

export function InvoiceWhatsAppDialog({
  sale,
  close,
}: {
  sale: Sale;
  close: () => void;
}) {
  const [phone, setPhone] = useState(sale.customerPhone ?? "");
  const [copyFeedback, setCopyFeedback] = useState("");
  const status = useQuery({
    queryKey: ["billing", "sale", sale.id],
    queryFn: () => billing.sale(sale.id),
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const share = useMutation({ mutationFn: billing.shareInvoice });
  const invoice = shareableInvoice(
    status.data?.documents,
    status.data?.saleStatus,
  );
  const number = invoice?.number;
  const invoiceLink = share.data?.url;
  const message =
    number && invoiceLink ? invoiceWhatsAppMessage(number, invoiceLink) : "";
  const chat =
    number && invoiceLink
      ? invoiceWhatsAppUrl(phone, number, invoiceLink)
      : null;

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopyFeedback("Mensaje copiado. Pegalo en el chat de WhatsApp.");
    } catch {
      setCopyFeedback("Seleccioná y copiá el mensaje del campo de arriba.");
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Enviar factura por WhatsApp</DialogTitle>
          <DialogDescription>
            {number ? `Factura C ${number}` : `Venta ${sale.number}`}
          </DialogDescription>
        </DialogHeader>
        {status.isFetching ? (
          <p className="text-sm" role="status">
            Consultando el comprobante…
          </p>
        ) : status.error ? (
          <p className="text-sm text-destructive" role="alert">
            {status.error.message}
          </p>
        ) : !invoice || !number ? (
          <p className="text-sm">
            Esta venta no tiene una Factura C vigente autorizada en producción.
          </p>
        ) : (
          <>
            {share.data ? (
              <>
                <p className="text-sm text-muted-foreground">
                  El enlace vence el {formatDateTimeAR(share.data.expiresAt)}.
                  Compartilo con el cliente.
                </p>
                <div className="grid gap-2">
                  <Label htmlFor="invoice-whatsapp-message">
                    Mensaje para el chat
                  </Label>
                  <Textarea
                    id="invoice-whatsapp-message"
                    rows={4}
                    readOnly
                    value={message}
                  />
                  {copyFeedback && (
                    <p role="status" className="text-sm text-muted-foreground">
                      {copyFeedback}
                    </p>
                  )}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="invoice-whatsapp-phone">
                    Celular para abrir el chat (opcional)
                  </Label>
                  <Input
                    id="invoice-whatsapp-phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    maxLength={40}
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder="Celular con código de área"
                  />
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Generá un enlace para que el cliente descargue esta factura.
              </p>
            )}
            {share.error && (
              <p className="text-sm text-destructive" role="alert">
                {share.error.message}
              </p>
            )}
            <DialogFooter className="flex-wrap">
              {share.data ? (
                <>
                  {chat && (
                    <Button type="button" variant="outline" asChild>
                      <a href={chat} target="_blank" rel="noopener noreferrer">
                        <MessageCircle aria-hidden="true" /> Abrir WhatsApp
                      </a>
                    </Button>
                  )}
                  <Button type="button" onClick={() => void copyMessage()}>
                    <Copy aria-hidden="true" /> Copiar mensaje
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="outline" asChild>
                    <a href={billing.pdfUrl(invoice.id)}>
                      <Download aria-hidden="true" /> Descargar PDF
                    </a>
                  </Button>
                  <Button
                    type="button"
                    disabled={share.isPending}
                    onClick={() => share.mutate(invoice.id)}
                  >
                    <Link aria-hidden="true" />
                    {share.isPending ? "Generando…" : "Generar enlace"}
                  </Button>
                </>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
