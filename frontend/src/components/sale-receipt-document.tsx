import { Fragment, type ReactNode } from "react";
import { shippingDetailFields } from "@/lib/customer-details";
import type { SaleReceiptResponse } from "@/lib/desktop-printer";
import { formatReceiptDateTimeAR } from "@/lib/formatters";
import { formatAmountCentsAsARS, saleRoundingAmountCents } from "@/lib/money";
import { formatCardPayment } from "@/lib/payment-methods";
import { basisPointsToPercentInput } from "@/lib/payment-pricing";
import { pricingContextLabel } from "@/lib/price-lists";
import { buildReceiptHeaderLines } from "@/lib/receipt-view";
import "./sale-receipt-document.css";

type ReceiptProps = {
  receipt: SaleReceiptResponse;
  comboTicketMode: "ComboLine" | "ComboWithComponents";
};

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function SaleReceiptDocument({
  receipt,
  comboTicketMode,
}: ReceiptProps) {
  const { sale, shipping, totals, legend } = receipt;
  const finance = sale.finance;
  const rounding = saleRoundingAmountCents(totals);
  const cancelled = sale.status === "Anulada";
  const comparable = (value: string) =>
    value.toLocaleLowerCase("es").replace(/[\s.,·]/g, "");
  const footer = receipt.receipt.footer.trim();

  return (
    <article className="sale-receipt">
      <header>
        <h1>Comprobante {sale.number}</h1>
        {buildReceiptHeaderLines(receipt).map((line, index) => (
          <p key={index}>{line}</p>
        ))}
        <p>
          {formatReceiptDateTimeAR(sale.date)} ·{" "}
          {cancelled ? "Anulada" : sale.deliveryStatus}
        </p>
      </header>
      <section aria-label="Cliente y envío">
        <p>
          <strong>Cliente</strong>{" "}
          {sale.customerName?.trim() || "Consumidor final"}
        </p>
        {sale.customerPhone && (
          <p>
            <strong>Celular</strong> {sale.customerPhone}
          </p>
        )}
        {shippingDetailFields.map(({ key, label }) =>
          shipping?.[key] ? (
            <p key={key}>
              <strong>{label}</strong> {shipping[key]}
            </p>
          ) : null,
        )}
        {receipt.wholesaleEnabled !== false && (
          <p>{pricingContextLabel(sale.pricingSnapshot)}</p>
        )}
      </section>
      <section aria-label="Productos e importes">
        <table>
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col">Cantidad</th>
              <th scope="col">Precio unitario</th>
              <th scope="col">Importe</th>
            </tr>
          </thead>
          <tbody>
            {receipt.items.map((item, index) => (
              <tr key={index}>
                <td>
                  {item.name || item.productName || "Producto"}
                  {item.itemType === "Combo" &&
                    comboTicketMode === "ComboWithComponents" &&
                    item.components?.map((component, index) => (
                      <small key={index}>
                        {component.qty}×{" "}
                        {component.productName ?? component.name ?? "Producto"}
                      </small>
                    ))}
                  {item.cutModels?.map(({ model, qty }) => (
                    <small key={model}>
                      {qty}× {model}
                    </small>
                  ))}
                </td>
                <td>{item.qty}</td>
                <td>{formatAmountCentsAsARS(item.unitPriceAmountCents)}</td>
                <td>{formatAmountCentsAsARS(item.lineTotalAmountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl>
          {(totals.discountAmountCents > 0 ||
            totals.surchargeAmountCents > 0 ||
            rounding !== 0) && (
            <Detail label="Subtotal">
              {formatAmountCentsAsARS(totals.subtotalAmountCents)}
            </Detail>
          )}
          {totals.discountAmountCents > 0 && (
            <Detail
              label={sale.couponCode ? `Cupón ${sale.couponCode}` : "Descuento"}
            >
              {formatAmountCentsAsARS(-totals.discountAmountCents)}
            </Detail>
          )}
          {totals.surchargeAmountCents > 0 && (
            <Detail
              label={
                finance?.payments
                  ? "Recargo"
                  : `Recargo ${basisPointsToPercentInput(sale.surchargeBasisPoints)}%`
              }
            >
              {formatAmountCentsAsARS(totals.surchargeAmountCents)}
            </Detail>
          )}
          {rounding !== 0 && (
            <Detail label="Redondeo">{formatAmountCentsAsARS(rounding)}</Detail>
          )}
          <Detail label="Total">
            {formatAmountCentsAsARS(totals.totalAmountCents)}
          </Detail>
          <Detail label="Pago">
            {sale.paymentTerms === "DirectInstallments"
              ? "Cuotas directas"
              : sale.payment}
          </Detail>
          {finance?.payments?.map((part, index) => (
            <Fragment key={index}>
              <Detail label={part.paymentMethodName}>
                {formatAmountCentsAsARS(part.amountCents)}
              </Detail>
              {part.cardPayment && (
                <Detail label="Tarjeta">
                  {formatCardPayment(part.cardPayment)}
                </Detail>
              )}
            </Fragment>
          ))}
          {finance?.cardPayment && !finance.payments && (
            <Detail label="Tarjeta">
              {formatCardPayment(finance.cardPayment)}
            </Detail>
          )}
          {finance &&
            !finance.payments &&
            finance.paymentTerms !== "Immediate" && (
              <>
                <Detail label="Anticipo">
                  {formatAmountCentsAsARS(finance.upfrontAmountCents)}
                </Detail>
                <Detail label="Financiado">
                  {formatAmountCentsAsARS(finance.financedAmountCents)}
                </Detail>
                {finance.installments.map((item) => (
                  <Detail
                    key={item.number}
                    label={`Cuota ${item.number} · ${item.dueDate}`}
                  >
                    {formatAmountCentsAsARS(item.amountCents)}
                  </Detail>
                ))}
                {finance.cardPlan && (
                  <>
                    <Detail label="Cuotas tarjeta">
                      {finance.cardPlan.installmentCount}
                    </Detail>
                    <Detail label="Procesador">
                      {finance.cardPlan.processor}
                    </Detail>
                    {finance.cardPlan.reference && (
                      <Detail label="Referencia">
                        {finance.cardPlan.reference}
                      </Detail>
                    )}
                  </>
                )}
              </>
            )}
          {totals.cashReceivedAmountCents !== null &&
            totals.changeAmountCents !== null && (
              <>
                <Detail label="Recibido">
                  {formatAmountCentsAsARS(totals.cashReceivedAmountCents)}
                </Detail>
                <Detail label="Vuelto">
                  {formatAmountCentsAsARS(totals.changeAmountCents)}
                </Detail>
              </>
            )}
        </dl>
      </section>
      <footer>
        {cancelled && (
          <p>
            <strong>Venta anulada</strong>
          </p>
        )}
        {footer && comparable(footer) !== comparable(legend) && <p>{footer}</p>}
        <p>{legend}</p>
      </footer>
    </article>
  );
}
