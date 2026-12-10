import { useMenu } from '@/features/catalog/hooks/use-menu';
import { uploadMenuImage } from '@/features/catalog/services/upload-menu-image';
import { api } from '@/services/api';
import { type Product } from '@/types/catalog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  useInventoryAccess,
  useInventoryCommand,
} from '@/features/inventory/hooks';
import type { InventoryScope } from '@/features/inventory/types';
import type {
  BaseRecipe,
  RecipeIngredient,
} from '../components/product-recipe';

const baseTarget = { variant_id: '', modifier_id: '', fulfillment: 'all' };

export function useMenuEditor(userId?: string) {
  const menu = useMenu(),
    client = useQueryClient();
  const [deleting, setDeleting] = useState<Product | null>(null);
  const [edit, setEdit] = useState<any>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [imageFile, setImageFile] = useState<File | null>(null),
    [search, setSearch] = useState(''),
    [page, setPage] = useState(1);
  const pageSize = 8;
  const products = menu.data?.products ?? [];
  const access = useInventoryAccess(userId);
  const organization = access.data?.[0];
  const [branch, setRecipeBranch] = useState('');
  const branchId =
    organization?.branches.find((row) => row.id === branch)?.id ??
    organization?.branches[0]?.id;
  const scope =
    organization && branchId && userId
      ? { organization, branchId, userId }
      : undefined;
  const productCommand = useInventoryCommand(
    scope ??
      ({
        userId: '',
        branchId: '',
        organization: { organization_id: '' },
      } as InventoryScope),
    'menu_product_save',
  );
  const [target, setRecipeTarget] = useState(baseTarget);
  const targetKey = JSON.stringify(target);
  const [recipeDrafts, setRecipeDrafts] = useState<
    Record<
      string,
      {
        id: string;
        version: number;
        target: typeof target;
        ingredients: RecipeIngredient[];
      }
    >
  >({});
  const recipeDraft = recipeDrafts[targetKey];
  const pendingRecipes = Object.values(recipeDrafts).filter(
    (draft) => draft.id === edit?.id,
  );
  const [ingredientEditing, setIngredientEditing] = useState(false);
  const recipeStatuses = useQuery({
    queryKey: [
      'inventory',
      userId,
      organization?.organization_id,
      branchId,
      'menu-recipe-status',
    ],
    enabled: !!scope,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('menu_recipes_read', {
        p_org: organization!.organization_id,
        p_branch: branchId,
      });
      if (error) throw error;
      return data as Record<string, 'complete' | 'incomplete' | 'not_tracked'>;
    },
  });
  const existing = !!edit && products.some((product) => product.id === edit.id);
  const currentRecipe = useQuery({
    queryKey: [
      'inventory',
      userId,
      organization?.organization_id,
      branchId,
      'menu-recipe',
      edit?.id,
      targetKey,
    ],
    enabled: !!scope && existing,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('menu_recipes_read', {
        p_org: organization!.organization_id,
        p_branch: branchId,
        p_product: edit.id,
        p_variant: target.variant_id || null,
        p_modifier: target.modifier_id || null,
        p_fulfillment: target.fulfillment,
      });
      if (error) throw error;
      return data as BaseRecipe;
    },
  });
  const baseRecipe: BaseRecipe | undefined = existing
    ? currentRecipe.data
    : { version: 0, tracked: true, ingredients: [] };
  const recipe =
    baseRecipe && recipeDraft?.id === edit?.id && recipeDraft
      ? { ...baseRecipe, tracked: true, ingredients: recipeDraft.ingredients }
      : baseRecipe;
  const recipeLoading =
    access.isPending || (existing && currentRecipe.isPending);
  const recipeError = access.error || currentRecipe.error;
  const saveBlocked =
    !scope || recipeLoading || !!recipeError || ingredientEditing;
  const filteredProducts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return products;
    return products.filter((product) =>
      [product.name, product.category, product.slug]
        .filter(Boolean)
        .some((value) => String(value).toLocaleLowerCase().includes(query)),
    );
  }, [products, search]);
  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageProducts = filteredProducts.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  useEffect(() => setPage(1), [search]);
  useEffect(
    () => setPage((value) => Math.min(value, totalPages)),
    [totalPages],
  );
  const blankProduct = () => {
    setRecipeTarget(baseTarget);
    setRecipeDrafts({});
    setIngredientEditing(false);
    return {
      id: crypto.randomUUID(),
      slug: '',
      name: '',
      name_ar: '',
      category_id: menu.data?.categories[0]?.id ?? '',
      description: '',
      description_ar: '',
      price_minor: 0,
      available: false,
      active: true,
      image: '',
      illustrative: false,
    };
  };
  const editProduct = (product: Product) => {
    setRecipeDrafts({});
    setRecipeTarget(baseTarget);
    setIngredientEditing(false);
    setImageFile(null);
    setEdit(
      Object.fromEntries(
        [
          'id',
          'slug',
          'name',
          'name_ar',
          'category_id',
          'description',
          'description_ar',
          'price_minor',
          'available',
          'active',
          'image',
          'illustrative',
        ].map((key) => [key, product[key as keyof Product]]),
      ),
    );
  };
  async function save(record: any) {
    if (busy || uploading || imageFile || saveBlocked || !scope) return;
    setBusy(true);
    setError('');
    try {
      const saved = await productCommand.execute('menu.product.save', {
        branch_id: scope.branchId,
        product: record,
        recipes: pendingRecipes
          .filter((draft) => draft.version || draft.ingredients.length)
          .map((draft) => ({
            ...draft.target,
            variant_id: draft.target.variant_id || null,
            modifier_id: draft.target.modifier_id || null,
            version: draft.version,
            ingredients: draft.ingredients.map((row) => ({
              item_id: row.item_id,
              quantity: row.quantity,
              ...(row.replaces_item_id
                ? { replaces_item_id: row.replaces_item_id }
                : {}),
            })),
          })),
      });
      if (!saved) return;
      await client.invalidateQueries({ queryKey: ['menu'] });
      setRecipeDrafts({});
      setRecipeTarget(baseTarget);
      setImageFile(null);
      setEdit(null);
    } catch (e) {
      const message = (e as { message?: string })?.message;
      setError(
        message === 'RECIPE_INCOMPLETE'
          ? 'Complete the recipe before making this product available, or save it as unavailable.'
          : message || String(e),
      );
    } finally {
      setBusy(false);
    }
  }
  async function deleteProduct() {
    if (!deleting || busy) return;
    setBusy(true);
    setError('');
    try {
      await api('menu_delete', { id: deleting.id });
      await client.invalidateQueries({ queryKey: ['menu'] });
      setDeleting(null);
    } catch {
      setError('Could not delete this product. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  async function uploadImage(file: File | null) {
    if (!file) return;
    setImageFile(file);
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadMenuImage(file);
      setEdit((current: any) => ({ ...current, image: uploaded.url }));
      setImageFile(null);
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      setError(
        message === 'INVALID_FILE_SIZE'
          ? 'Choose an image up to 2 MB.'
          : message === 'INVALID_FILE_TYPE'
            ? 'Choose a JPG, PNG, or WebP image.'
            : message === 'UNAUTHENTICATED'
              ? 'Your session has expired. Sign in again to upload this image.'
              : 'The image could not be uploaded. Check your connection and choose the image again to retry.',
      );
    } finally {
      setUploading(false);
    }
  }

  return {
    menu,
    client,
    deleting,
    setDeleting,
    edit,
    setEdit,
    error,
    setError,
    busy,
    setBusy,
    uploading,
    setUploading,
    imageFile,
    setImageFile,
    search,
    setSearch,
    page,
    setPage,
    pageSize,
    products,
    filteredProducts,
    totalPages,
    currentPage,
    pageProducts,
    blankProduct,
    editProduct,
    save,
    deleteProduct,
    uploadImage,
    scope,
    recipe,
    recipeStatuses,
    recipeLoading,
    recipeError,
    saveBlocked,
    setRecipeBranch,
    recipeBranchLocked: ingredientEditing || pendingRecipes.length > 0,
    target,
    targetKey,
    setRecipeTarget,
    ingredientEditing,
    updateRecipe: (ingredients: RecipeIngredient[]) =>
      setRecipeDrafts((previous) => ({
        ...previous,
        [targetKey]: {
          id: edit.id,
          target,
          version: recipe?.version ?? 0,
          ingredients,
        },
      })),
    setIngredientEditing,
  };
}
export type Controller = ReturnType<typeof useMenuEditor>;
