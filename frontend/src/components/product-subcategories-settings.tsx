import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { CategorySetting, Product } from "@/lib/contracts";
import { formatAmountCentsAsARS } from "@/lib/money";
import { getMutationErrorMessage } from "@/lib/mutation-errors";
import { parseOptionalFilmPrice } from "@/lib/product-pricing";
import { settingsRepository } from "@/lib/repositories/settings-repository";

export function ProductSubcategoriesSettings({
  categories,
  products,
}: {
  categories: CategorySetting[];
  products: Product[];
}) {
  const queryClient = useQueryClient();
  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [filmBasePrice, setFilmBasePrice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const category =
    categories.find((item) => item.id === categoryId) ?? categories[0];
  const subcategories = category?.subcategories ?? [];
  const showFilmPrice =
    subcategories.some(
      (subcategory) => subcategory.filmBasePriceAmountCents != null,
    ) ||
    products.some(
      (product) => product.categoryId === category?.id && product.filmPackId,
    );

  const refreshCatalog = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["settings"] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
      queryClient.invalidateQueries({ queryKey: ["price-preview"] }),
      queryClient.invalidateQueries({ queryKey: ["sale-price"] }),
      queryClient.invalidateQueries({ queryKey: ["sale-quote"] }),
    ]);
  const save = useMutation({
    mutationFn: (input: {
      categoryId: string;
      name: string;
      id: string | null;
      filmBasePriceAmountCents?: number | null;
    }) =>
      input.id
        ? settingsRepository.updateSubcategory(
            input.categoryId,
            input.id,
            input.name,
            input.filmBasePriceAmountCents,
          )
        : settingsRepository.createSubcategory(
            input.categoryId,
            input.name,
            input.filmBasePriceAmountCents,
          ),
    onSuccess: refreshCatalog,
  });
  const remove = useMutation({
    mutationFn: ({ categoryId, id }: { categoryId: string; id: string }) =>
      settingsRepository.deleteSubcategory(categoryId, id),
    onSuccess: refreshCatalog,
  });
  const busy = save.isPending || remove.isPending;

  const clearForm = () => {
    setName("");
    setFilmBasePrice("");
    setEditingId(null);
  };

  if (!category) {
    return (
      <p className="text-sm text-muted-foreground">Agregá un rubro primero.</p>
    );
  }

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="subcategory-parent">Rubro</Label>
        <Select
          value={category.id}
          onValueChange={(id) => {
            setCategoryId(id);
            clearForm();
          }}
          disabled={busy}
        >
          <SelectTrigger id="subcategory-parent" className="w-full sm:max-w-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {categories.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <form
        className="space-y-2"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim() || busy) return;
          try {
            await save.mutateAsync({
              categoryId: category.id,
              name: name.trim(),
              id: editingId,
              filmBasePriceAmountCents: showFilmPrice
                ? parseOptionalFilmPrice(filmBasePrice)
                : undefined,
            });
            clearForm();
          } catch (error) {
            toast.error(
              getMutationErrorMessage(error, "No se pudo guardar el subrubro."),
            );
          }
        }}
      >
        {showFilmPrice && (
          <div className="space-y-1.5">
            <Label htmlFor="subcategory-film-price">
              Precio base por lámina (opcional)
            </Label>
            <Input
              id="subcategory-film-price"
              inputMode="decimal"
              className="sm:max-w-xs"
              value={filmBasePrice}
              onChange={(event) => setFilmBasePrice(event.target.value)}
              disabled={busy}
            />
            <p className="text-xs text-muted-foreground">
              Se aplica a los modelos que no tienen un precio propio.
            </p>
          </div>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            aria-label="Nombre del subrubro"
            placeholder="Nombre del subrubro"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={!name.trim() || busy}
          >
            {!editingId && <Plus />}
            {editingId ? "Guardar cambios" : "Agregar subrubro"}
          </Button>
          {editingId && (
            <Button
              type="button"
              variant="ghost"
              onClick={clearForm}
              disabled={busy}
            >
              Cancelar
            </Button>
          )}
        </div>
      </form>
      {subcategories.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Todavía no hay subrubros.
        </p>
      ) : (
        <ul>
          {subcategories.map((subcategory) => {
            const inUse = products.some(
              (product) => product.subcategoryId === subcategory.id,
            );
            return (
              <li
                key={subcategory.id}
                className="flex items-center justify-between gap-3 border-t border-border py-2"
              >
                <span className="min-w-0 break-words text-sm">
                  {subcategory.name}
                  {subcategory.filmBasePriceAmountCents != null && (
                    <span className="block text-xs text-muted-foreground">
                      {formatAmountCentsAsARS(
                        subcategory.filmBasePriceAmountCents,
                      )}{" "}
                      por lámina
                    </span>
                  )}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Editar ${subcategory.name}`}
                    onClick={() => {
                      setEditingId(subcategory.id);
                      setName(subcategory.name);
                      setFilmBasePrice(
                        subcategory.filmBasePriceAmountCents == null
                          ? ""
                          : formatAmountCentsAsARS(
                              subcategory.filmBasePriceAmountCents,
                            ),
                      );
                    }}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={busy || inUse}
                    title={
                      inUse ? "Tiene productos asociados" : "Eliminar subrubro"
                    }
                    aria-label={`Eliminar ${subcategory.name}`}
                    onClick={async () => {
                      try {
                        await remove.mutateAsync({
                          categoryId: category.id,
                          id: subcategory.id,
                        });
                        if (editingId === subcategory.id) clearForm();
                      } catch (error) {
                        toast.error(
                          getMutationErrorMessage(
                            error,
                            "No se pudo eliminar el subrubro.",
                          ),
                        );
                      }
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
