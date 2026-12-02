import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { CustomerForm } from "./collections-forms";
import { PriceListCustomerForm } from "./price-list-customer-form";

it("requires a phone when creating a customer from a price list", () => {
  const html = renderToStaticMarkup(
    <PriceListCustomerForm
      initialSearch="Cliente de prueba"
      pending={false}
      onSubmit={vi.fn()}
      onBack={vi.fn()}
    />,
  );

  expect(html).toMatch(/<input(?=[^>]*type="tel")(?=[^>]*required="")/);
  expect(html).toMatch(/<button(?=[^>]*type="submit")[^>]*disabled=""[^>]*>/);
});

it("requires a phone for a new customer and accepts editing a customer without one", () => {
  const submit = vi.fn();
  const customer = {
    id: "legacy",
    name: "Cliente anterior",
    phone: null,
    notes: null,
    active: true,
    createdAt: "",
    updatedAt: "",
  };

  const creation = renderToStaticMarkup(
    <CustomerForm pending={false} submit={submit} />,
  );
  const editing = renderToStaticMarkup(
    <CustomerForm customer={customer} pending={false} submit={submit} />,
  );

  expect(creation).toMatch(/<input(?=[^>]*type="tel")(?=[^>]*required="")/);
  expect(editing).toMatch(/<input(?=[^>]*type="tel")(?![^>]*required="")/);
  expect(editing).not.toMatch(/<button[^>]*disabled=""/);
});
