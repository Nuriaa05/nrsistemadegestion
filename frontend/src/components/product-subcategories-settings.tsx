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
import { getMutationErrorMessage } from "@/lib/mutation-errors";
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const category =
    categories.find((item) => item.id === categoryId) ?? categories[0];
  const subcategories = category?.subcategories ?? [];

  const refreshCatalog = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["settings"] }),
      queryClient.invalidateQueries({ queryKey: ["products"] }),
    ]);
  const save = useMutation({
    mutationFn: (input: {
      categoryId: string;
      name: string;
      id: string | null;
    }) =>
      input.id
        ? settingsRepository.updateSubcategory(
            input.categoryId,
            input.id,
            input.name,
          )
        : settingsRepository.createSubcategory(input.categoryId, input.name),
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
    setEditingId(null);
  };

  if (!category) {
    return (
      <p className="text-sm text-muted-foreground">
        Agregá una categoría primero.
      </p>
    );
  }

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="subcategory-parent">Categoría</Label>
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
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim() || busy) return;
          try {
            await save.mutateAsync({
              categoryId: category.id,
              name: name.trim(),
              id: editingId,
            });
            clearForm();
          } catch (error) {
            toast.error(
              getMutationErrorMessage(
                error,
                "No se pudo guardar la subcategoría.",
              ),
            );
          }
        }}
      >
        <Input
          aria-label="Nombre de la subcategoría"
          placeholder="Nombre de la subcategoría"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          disabled={busy}
        />
        <Button type="submit" variant="outline" disabled={!name.trim() || busy}>
          {!editingId && <Plus />}
          {editingId ? "Guardar cambios" : "Agregar subcategoría"}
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
      </form>
      {subcategories.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Todavía no hay subcategorías.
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
                      inUse
                        ? "Tiene productos asociados"
                        : "Eliminar subcategoría"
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
                            "No se pudo eliminar la subcategoría.",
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
