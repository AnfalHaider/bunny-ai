export function discount(total, percent) {
  if (percent < 0 || percent > 100) throw new RangeError('percent out of range');
  return Math.round(total * (1 - percent / 100) * 100) / 100;
}
export function tax(amount, rate) {
  return Math.round(amount * rate * 100) / 100;
}
export function total(items) {
  return items.reduce((s, i) => s + i.price * i.qty, 0);
}
export function formatMoney(n) {
  return '$' + n.toFixed(1);
}
export function splitBill(amount, people) {
  return Math.floor((amount / people) * 100) / 100;
}
