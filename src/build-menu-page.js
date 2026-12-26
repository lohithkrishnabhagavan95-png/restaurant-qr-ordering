const PAGE = __MENU_HTML__;
const table = String($('Guest Menu Page').first().json.query.table ?? '');
const data = {
  restaurant: $env.RESTAURANT_NAME || 'Our restaurant',
  table: /^[A-Za-z0-9-]{1,10}$/.test(table) ? table : '',
  menu: $input.all().map(i => i.json)
    .filter(r => r.item && String(r.sold_out).toUpperCase() !== 'TRUE')
    .map(({ item, price, photo_url, spice, allergens, category }) => ({ item, price: Number(price), photo_url, spice, allergens, category })),
};
// Escaping "<" keeps sheet text from closing the script tag it is embedded in.
return [{ json: { html: PAGE.replace('__DATA__', () => JSON.stringify(data).replace(/</g, '\\u003c')) } }];
