export function normalizeCategoryFilterParams(searchParams, categorySelected, routeType) {
  const params = new URLSearchParams(searchParams);
  if (categorySelected && !routeType && params.has('type')) {
    params.delete('type');
    params.delete('page');
  }
  return params;
}

export function updateShopFilterParams(searchParams, key, value, routeType) {
  const params = new URLSearchParams(searchParams);
  if (value) params.set(key, value);
  else params.delete(key);
  if (key === 'category' && value && !routeType) params.delete('type');
  if (key !== 'page') params.delete('page');
  return params;
}

export function clearShopFilterParams(routeType) {
  return routeType ? new URLSearchParams({ type: routeType }) : new URLSearchParams();
}
