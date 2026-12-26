export function canWarm(item){
  return item.identity.endsWith(':Single') && /\b(?:croissant|danish|sandwich|muffin|bagel|wrap|loaf|bread|scone|grilled cheese|panini|focaccia|buns?)\b/i.test(item.name);
}

export function warmed(item){
  return canWarm(item) && item.instructions.includes('warmed');
}
