import directory from './data/starbucks-menu-directory.json' with {type:'json'};
import snapshot from './data/menu-recipes.json' with {type:'json'};

const current = snapshot.directoryVersion === directory.version;

export const menuRecipeSnapshot = snapshot;

export function getMenuRecipe(identity, size) {
  if (!current) return undefined;
  const product = Object.hasOwn(snapshot.products, identity) ? snapshot.products[identity] : undefined;
  if (!product) return undefined;
  if (size == null) return product.sizes.find(entry => entry.sizeCode === product.defaultSizeCode);
  const key = String(size).trim().toLowerCase();
  return product.sizes.find(entry => [entry.sizeCode, entry.name, entry.size, entry.sku]
    .some(value => value?.toLowerCase() === key));
}

export function getMenuRecipeIngredients() {
  return current ? snapshot.ingredients : [];
}
