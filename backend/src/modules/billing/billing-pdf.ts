import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { buffer } from "node:stream/consumers";
import {
  CREDIT_NOTE_C,
  displayFiscalNumber,
  fiscalQr,
  fiscalRoundingAmountCents,
  readSnapshot,
} from "./fiscal-document";
import {
  fiscalAmount,
  fiscalDateLabel,
  fiscalDocumentTitle,
  fiscalRecipientDocumentLabel,
  type PrintableFiscalDocument,
} from "./billing-print";

const margin = 42;
const rowGap = 8;

export async function fiscalDocumentPdf(document: PrintableFiscalDocument) {
  const data = readSnapshot(document.snapshot);
  const rounding = fiscalRoundingAmountCents(data);
  const { issuer, recipient } = data;
  const title = fiscalDocumentTitle(document.type);
  const number = displayFiscalNumber(issuer.pointOfSale, document.number);
  const qr = await QRCode.toBuffer(
    fiscalQr(data, document.type, document.number, document.cae),
    { margin: 4, width: 256 },
  );
  const pdf = new PDFDocument({
    size: "A4",
    margin,
    info: { Title: `${title} ${number}` },
  });
  const result = buffer(pdf);
  const width = pdf.page.width - 2 * margin;
  const bottom = pdf.page.height - margin;
  const text = (value: string, size = 10, bold = false) => {
    pdf
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(size)
      .text(value);
  };
  const rule = () => {
    pdf
      .moveTo(margin, pdf.y)
      .lineTo(margin + width, pdf.y)
      .strokeColor("#A6A6A6")
      .stroke();
    pdf.moveDown(0.55);
  };
  const proof = () => {
    if (document.environment === "homologation")
      text("HOMOLOGACIÓN · COMPROBANTE DE PRUEBA", 11, true);
  };
  const nextPage = () => {
    pdf.addPage();
    proof();
    text(`${title} ${number}`, 12, true);
    pdf.moveDown(0.5);
  };

  proof();
  text(title, 20, true);
  text(
    `Código ${String(document.type).padStart(3, "0")}  ·  Punto de venta y número ${number}`,
  );
  text(`Fecha de emisión ${fiscalDateLabel(data.date)}`);
  pdf.moveDown();
  text(issuer.name, 12, true);
  text(issuer.address);
  text("Responsable Monotributo");
  text(`CUIT ${issuer.cuit}  ·  Ingresos Brutos ${issuer.grossIncome}`);
  text(`Inicio de actividades ${fiscalDateLabel(issuer.activityStart)}`);
  pdf.moveDown();
  rule();
  text(recipient.name ?? "Consumidor final", 12, true);
  text(
    `Condición frente al IVA · ${recipient.vatDescription ?? "Consumidor final"}`,
  );
  if (recipient.documentType !== 99) {
    text(
      `${fiscalRecipientDocumentLabel(recipient.documentType)} ${recipient.documentNumber}`,
    );
    if (recipient.address) text(recipient.address);
  }
  text(`Condición de venta · ${data.payment}`);
  if (data.associated) {
    text(
      `Factura C asociada ${displayFiscalNumber(data.associated.pointOfSale, data.associated.number)}`,
    );
  }
  if (document.cancelReason) text(`Motivo · ${document.cancelReason}`);
  pdf.moveDown();

  const widths = [width - 240, 50, 100, 90];
  const writeRow = (values: string[], header = false) => {
    pdf.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(10);
    const options = (index: number) => ({
      width: widths[index] - rowGap,
      align: index === 0 ? ("left" as const) : ("right" as const),
    });
    const rowHeight = Math.max(
      ...values.map((value, index) =>
        pdf.heightOfString(value, options(index)),
      ),
    );
    const y = pdf.y;
    let x = margin;
    values.forEach((value, index) => {
      pdf.text(value, x, y, options(index));
      x += widths[index];
    });
    pdf.x = margin;
    pdf.y = y + rowHeight + rowGap;
  };
  const tableHeader = () => {
    writeRow(["Producto", "Cant.", "Precio unitario", "Importe"], true);
    rule();
  };
  if (pdf.y + 40 > bottom) nextPage();
  tableHeader();
  for (const line of data.lines) {
    const productHeight = pdf
      .font("Helvetica")
      .fontSize(10)
      .heightOfString(line.productName, { width: widths[0] - rowGap });
    if (pdf.y + productHeight + rowGap > bottom) {
      nextPage();
      tableHeader();
    }
    writeRow([
      line.productName,
      String(line.qty),
      fiscalAmount(line.unitPriceAmountCents),
      fiscalAmount(line.lineTotalAmountCents),
    ]);
  }

  if (pdf.y + 190 > bottom) nextPage();
  rule();
  text(`Subtotal  ${fiscalAmount(data.subtotalAmountCents)}`);
  if (data.discountAmountCents)
    text(`Descuento  ${fiscalAmount(-data.discountAmountCents)}`);
  if (data.surchargeAmountCents)
    text(`Recargo  ${fiscalAmount(data.surchargeAmountCents)}`);
  if (rounding) text(`Redondeo  ${fiscalAmount(rounding)}`);
  text(`Total en pesos  ${fiscalAmount(data.totalAmountCents)}`, 13, true);
  pdf.moveDown();
  const qrY = pdf.y;
  pdf.image(qr, margin, qrY, { width: 106 });
  pdf
    .font("Helvetica-Bold")
    .fontSize(11)
    .text(`CAE ${document.cae}`, margin + 116, qrY + 29);
  pdf
    .font("Helvetica")
    .fontSize(10)
    .text(
      `Vencimiento del CAE ${fiscalDateLabel(document.caeExpiresAt ?? "")}`,
    );
  pdf.end();
  const prefix =
    document.type === CREDIT_NOTE_C ? "Nota-de-credito-C" : "Factura-C";
  return { filename: `${prefix}-${number}.pdf`, content: await result };
}
