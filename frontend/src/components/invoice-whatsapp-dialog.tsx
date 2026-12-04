import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, MessageCircle } from "lucide-react";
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
import { billing } from "@/lib/billing";
import type { Sale } from "@/lib/contracts";
import { invoiceWhatsAppUrl, shareableInvoice } from "@/lib/invoice-whatsapp";

export function InvoiceWhatsAppDialog({
  sale,
  close,
}: {
  sale: Sale;
  close: () => void;
}) {
  const [phone, setPhone] = useState(sale.customerPhone ?? "");
  const status = useQuery({
    queryKey: ["billing", "sale", sale.id],
    queryFn: () => billing.sale(sale.id),
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
  });
  const invoice = shareableInvoice(
    status.data?.documents,
    status.data?.saleStatus,
  );
  const number = invoice?.number;
  const link = number ? invoiceWhatsAppUrl(phone, number) : null;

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
            <div className="grid gap-2">
              <Label htmlFor="invoice-whatsapp-phone">
                Celular del cliente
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
              {!link && (
                <p className="text-sm text-muted-foreground">
                  Ingresá un celular completo para abrir el chat.
                </p>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              Descargá el PDF y adjuntalo en el chat de WhatsApp antes de
              enviar.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" asChild>
                <a href={billing.pdfUrl(invoice.id)}>
                  <Download aria-hidden="true" /> Descargar PDF
                </a>
              </Button>
              {link ? (
                <Button type="button" asChild>
                  <a href={link} target="_blank" rel="noopener noreferrer">
                    <MessageCircle aria-hidden="true" /> Abrir WhatsApp
                  </a>
                </Button>
              ) : (
                <Button type="button" disabled>
                  <MessageCircle aria-hidden="true" /> Abrir WhatsApp
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
