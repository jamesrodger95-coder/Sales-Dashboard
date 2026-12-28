export const james = '2586545000105614001';
export const priyam = '2586545000000121009';
export const box = 'eCommerce Measurement Box';
export function category(owner: string, event?: string | null) {
  if (owner === priyam && event === box) return 'Passive sales';
  if (owner !== james) return null;
  if (event === box || event === 'eCommerce') return 'Core e-commerce';
  if (event === 'MagniFlex Upgrade') return 'Upgrades';
  if (event === 'Black Friday') return 'Promotions';
  return null;
}
