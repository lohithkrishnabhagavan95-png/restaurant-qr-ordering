const today = $now.toFormat('yyyy-MM-dd');
const rows = $input.all().map(i => i.json).filter(r => String(r.created_at ?? '').startsWith(today));
return [{ json: { orders: rows.length, total: rows.reduce((sum, r) => sum + Number(r.total || 0), 0) } }];
