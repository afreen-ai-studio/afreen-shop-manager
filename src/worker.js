const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});
const id = () => crypto.randomUUID();
const enc = new TextEncoder();
async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
}
async function validSession(request, env) {
  const token = (request.headers.get("cookie") || "").split(";").map(x=>x.trim()).find(x=>x.startsWith("asm_session="))?.slice(12);
  if (!token || !env.SESSION_SECRET) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature || await sign(payload, env.SESSION_SECRET) !== signature) return false;
  try { const data = JSON.parse(atob(payload)); return data.exp > Date.now(); } catch { return false; }
}
function cookie(value, maxAge) { return `asm_session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`; }
async function body(request) { try { return await request.json(); } catch { return {}; } }
export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) {
   if (!env.DB) return json({error:"D1 binding DB is not configured"},500);
   if (url.pathname === "/api/health") return json({ok:true,app:"Afreen Shop Manager"});
   if (url.pathname === "/api/login" && request.method === "POST") {
    const data=await body(request);
    if (!env.ADMIN_PIN || String(data.pin||"") !== env.ADMIN_PIN) return json({error:"తప్పు PIN"},401);
    if (!env.SESSION_SECRET) return json({error:"SESSION_SECRET is not configured"},500);
    const payload=btoa(JSON.stringify({role:"owner",exp:Date.now()+8*60*60*1000}));
    const token=payload+"."+await sign(payload,env.SESSION_SECRET);
    return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json","cache-control":"no-store","set-cookie":cookie(token,8*60*60)}});
   }
   if (url.pathname === "/api/logout" && request.method === "POST") return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json","set-cookie":cookie("",0)}});
   if (!await validSession(request,env)) return json({error:"దయచేసి Login అవ్వండి"},401);
   try {
    if (url.pathname === "/api/dashboard" && request.method === "GET") {
     const [products,customers,sales,expenses,low]=await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n FROM products").first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM customers").first(),
      env.DB.prepare("SELECT COALESCE(SUM(total),0) AS n FROM sales WHERE date(sold_at)=date('now','localtime')").first(),
      env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS n FROM expenses WHERE spent_on=date('now','localtime')").first(),
      env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE stock_qty <= low_stock_at").first()
     ]);
     return json({products:products.n,customers:customers.n,todaySales:sales.n,todayExpenses:expenses.n,lowStock:low.n});
    }
    if (url.pathname === "/api/products" && request.method === "GET") { const {results}=await env.DB.prepare("SELECT * FROM products ORDER BY name LIMIT 500").all(); return json(results); }
    if (url.pathname === "/api/products" && request.method === "POST") {
     const d=await body(request); if (!d.name?.trim()) return json({error:"వస్తువు పేరు అవసరం"},400);
     const pid=id();
     await env.DB.prepare("INSERT INTO products(id,name,sku,category,purchase_price,sale_price,stock_qty,low_stock_at,unit) VALUES(?,?,?,?,?,?,?,?,?)").bind(pid,d.name.trim(),d.sku||null,d.category||null,Number(d.purchase_price)||0,Number(d.sale_price)||0,Number(d.stock_qty)||0,Number(d.low_stock_at)||5,d.unit||"pcs").run();
     return json({ok:true,id:pid},201);
    }
    if (url.pathname.startsWith("/api/products/") && request.method === "DELETE") { const pid=url.pathname.split("/").pop(); await env.DB.prepare("DELETE FROM products WHERE id=?").bind(pid).run(); return json({ok:true}); }
    if (url.pathname === "/api/customers" && request.method === "GET") { const {results}=await env.DB.prepare("SELECT * FROM customers ORDER BY name LIMIT 500").all(); return json(results); }
    if (url.pathname === "/api/customers" && request.method === "POST") {
     const d=await body(request); if (!d.name?.trim()) return json({error:"కస్టమర్ పేరు అవసరం"},400);
     const cid=id(); await env.DB.prepare("INSERT INTO customers(id,name,phone,address,opening_balance) VALUES(?,?,?,?,?)").bind(cid,d.name.trim(),d.phone||null,d.address||null,Number(d.opening_balance)||0).run(); return json({ok:true,id:cid},201);
    }
    if (url.pathname === "/api/expenses" && request.method === "GET") { const {results}=await env.DB.prepare("SELECT * FROM expenses ORDER BY spent_on DESC,created_at DESC LIMIT 500").all(); return json(results); }
    if (url.pathname === "/api/expenses" && request.method === "POST") {
     const d=await body(request); if (!d.title?.trim() || !(Number(d.amount)>=0)) return json({error:"ఖర్చు వివరాలు సరిచూడండి"},400);
     const eid=id(); await env.DB.prepare("INSERT INTO expenses(id,title,amount,category,spent_on,notes) VALUES(?,?,?,?,?,?)").bind(eid,d.title.trim(),Number(d.amount),d.category||null,d.spent_on||new Date().toISOString().slice(0,10),d.notes||null).run(); return json({ok:true,id:eid},201);
    }
    if (url.pathname === "/api/pos-data" && request.method === "GET") {
     const [p,c]=await Promise.all([env.DB.prepare("SELECT id,name,sku,sale_price,stock_qty,unit FROM products ORDER BY name").all(),env.DB.prepare("SELECT id,name,phone FROM customers ORDER BY name").all()]);
     return json({products:p.results,customers:c.results});
    }
    if (url.pathname === "/api/sales" && request.method === "POST") {
     const d=await body(request); const items=Array.isArray(d.items)?d.items:[];
     if(!items.length) return json({error:"బిల్లులో కనీసం ఒక వస్తువు ఉండాలి"},400);
     const ids=[...new Set(items.map(x=>String(x.product_id||"")))];
     const placeholders=ids.map(()=>"?").join(",");
     const found=await env.DB.prepare("SELECT id,name,sale_price,stock_qty FROM products WHERE id IN ("+placeholders+")").bind(...ids).all();
     const byId=new Map(found.results.map(p=>[p.id,p])); let subtotal=0; const normalized=[];
     for(const item of items){const p=byId.get(String(item.product_id));const qty=Number(item.qty);if(!p||!(qty>0))return json({error:"వస్తువు లేదా Quantity సరిచూడండి"},400);if(qty>Number(p.stock_qty))return json({error:p.name+" కు సరిపడా స్టాక్ లేదు"},400);const price=Number(p.sale_price);subtotal+=price*qty;normalized.push({product:p,qty,price,line:price*qty});}
     const discount=Math.max(0,Number(d.discount)||0);if(discount>subtotal)return json({error:"Discount మొత్తం Subtotal కంటే ఎక్కువ ఉండకూడదు"},400);
     const total=subtotal-discount;const paid=Number(d.paid)||0;if(paid<0||paid>total)return json({error:"Paid మొత్తం సరిచూడండి"},400);
     const saleId=id();const invoice="ASM-"+Date.now().toString();const statements=[env.DB.prepare("INSERT INTO sales(id,invoice_no,customer_id,subtotal,discount,total,paid,payment_method) VALUES(?,?,?,?,?,?,?,?)").bind(saleId,invoice,d.customer_id||null,subtotal,discount,total,paid,d.payment_method||"cash")];
     for(const x of normalized){statements.push(env.DB.prepare("INSERT INTO sale_items(id,sale_id,product_id,product_name,qty,unit_price,line_total) VALUES(?,?,?,?,?,?,?)").bind(id(),saleId,x.product.id,x.product.name,x.qty,x.price,x.line));statements.push(env.DB.prepare("UPDATE products SET stock_qty=stock_qty-?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(x.qty,x.product.id));statements.push(env.DB.prepare("INSERT INTO stock_movements(id,product_id,change_qty,reason,reference_id) VALUES(?,?,?,?,?)").bind(id(),x.product.id,-x.qty,"sale",saleId));}
     await env.DB.batch(statements);return json({ok:true,id:saleId,invoice_no:invoice,subtotal,discount,total,paid,balance:total-paid},201);
    }
    if (url.pathname === "/api/export/products.csv" && request.method === "GET") {
     const {results}=await env.DB.prepare("SELECT name,sku,category,purchase_price,sale_price,stock_qty,unit FROM products ORDER BY name").all();
     const cols=["name","sku","category","purchase_price","sale_price","stock_qty","unit"];
     const csv=[cols.join(","),...results.map(r=>cols.map(k=>`"${String(r[k]??"").replaceAll('"','""')}"`).join(","))].join("\r\n");
     return new Response("\uFEFF"+csv,{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="shop-products.csv"'}});
    }
    return json({error:"API endpoint not found"},404);
   } catch(e) { return json({error:"సర్వర్ సమస్య",detail:env.ENVIRONMENT==="development"?String(e):undefined},500); }
  }
  return env.ASSETS.fetch(request);
 }
};