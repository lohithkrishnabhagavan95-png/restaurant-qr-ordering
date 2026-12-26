// The webhook body is only a hint. `link` was fetched from Razorpay with our own key, so a forged call cannot mark a table paid.
const link = $('Verify with Razorpay').first().json;
if (link.status !== 'paid') return [];
const ids = String(link.notes?.order_ids ?? '').split(',');
// Already-paid rows drop out here, so a webhook that Razorpay retries sends no second receipt.
return $input.all().map(i => i.json)
  .filter(r => r.order_id && ids.includes(String(r.order_id)) && String(r.status).toLowerCase() !== 'paid')
  .map(r => ({ json: { order_id: r.order_id, status: 'Paid' } }));
