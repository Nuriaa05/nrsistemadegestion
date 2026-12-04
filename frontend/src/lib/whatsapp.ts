function whatsappNumber(value: string): string | null {
  const phone = value.trim();
  if (!/^\+?[0-9 .()-]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, "");
  if (phone.startsWith("+") || digits.startsWith("00")) {
    const international = digits.replace(/^00/, "");
    return /^[1-9]\d{7,14}$/.test(international) ? international : null;
  }
  if (/^549\d{10}$/.test(digits) || /^54\d{10}$/.test(digits)) return digits;

  let national = digits.replace(/^0/, "");
  if (national.length === 12)
    national = national.replace(/^(11|[23]\d{2,3})15(\d+)$/, "$1$2");
  return /^(11|[23]\d)\d{8}$/.test(national) ? "549" + national : null;
}

export function whatsAppChatUrl(value: string, message: string): string | null {
  const phone = whatsappNumber(value);
  return phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : null;
}
