// Meta posts every WhatsApp event here (delivery ticks included). Keep only text replies that start with 1 to 5.
const out = [];
for (const entry of $json.body?.entry ?? [])
  for (const change of entry.changes ?? [])
    for (const msg of change.value?.messages ?? []) {
      const m = String(msg.text?.body ?? '').match(/^\s*([1-5])(?:\s*\/\s*5)?(?![\d.])[\s,.:-]*([\s\S]*)$/);
      if (m) out.push({ json: { phone: String(msg.from), rating: Number(m[1]), comment: m[2].trim().slice(0, 500) || 'no comment' } });
    }
return out;
