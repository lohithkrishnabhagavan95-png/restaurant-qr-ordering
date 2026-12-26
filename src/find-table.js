// A rating only counts from a phone that has a paid order. Its latest one gives the table number.
const orders = $input.all().map(i => i.json);
return $('Parse Rating').all().flatMap(({ json: r }) => {
  const order = orders.findLast(o => String(o.phone) === r.phone && String(o.status).toLowerCase() === 'paid');
  return order ? [{ json: { ...r, table: order.table } }] : [];
});
