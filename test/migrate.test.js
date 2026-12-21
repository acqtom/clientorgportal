// Copying the old database's data in, once: what's here wins for people and connections, the old data for calls, clients and settings.
const test=require('node:test'),fs=require('fs'),os=require('os'),path=require('path');process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'mig-'));
const root=path.join(__dirname,'..'),db=require(root+'/db.js'),{copyOld}=require(root+'/migrate.js'),assert=require('assert');
test('copying the old database in',async()=>{
  await db.ready();
  await db.run("INSERT INTO users VALUES('new-owner','boss@x.co','Boss','owner','[]','h1')");
  await db.run("INSERT INTO items(kind,id,offer,value) VALUES('clients','ib','ib','{\"seed\":1}')");
  await db.run("INSERT INTO connections(id,offer,service,key,hint,state) VALUES('c-new','ib','stripe','k2','2222','{}')");
  const old={users:[{id:'old-owner',email:'boss@x.co',name:'Boss',role:'owner',offers:'[]',password:'h0'},{id:'m1',email:'rep@x.co',name:'Rep',role:'member',offers:'["ib"]',password:null}],
    items:[{seq:5,kind:'clients',id:'ib',offer:'ib',value:'{"team":[1]}'},{seq:6,kind:'calls',id:'c1',offer:'ib',value:'{"a":1}'},{seq:7,kind:'calls',id:'c2',offer:'ib',value:'{"a":2}'}],
    connections:[{id:'c-old',offer:'ib',service:'stripe',key:'k1',hint:'1111',state:'{}',ready:true,error:'',synced:'5',busy:'99',extra:'{}'},{id:'c-old2',offer:'ib',service:'ghl',key:'k3',hint:'3333',state:'{"seen":1}',ready:true,error:'',synced:'5',busy:'99',extra:'{"location":"x"}'}],
    synced:[{offer:'ib',service:'ghl',ref:'r1',value:'{}'}],hits:[{site:'site_x',day:'2026-12-20',k:'visits',n:3}],answers:[]};
  const r=await copyOld(async()=>old); assert.deepEqual(r.counts,{users:2,items:3,connections:2,synced:1,hits:1,answers:0});
  const users=await db.all('SELECT id,email FROM users ORDER BY email'); assert.deepEqual(users.map(u=>u.id),['new-owner','m1']);
  assert.equal((await db.one("SELECT value FROM items WHERE kind='clients' AND id='ib'")).value,'{"team":[1]}');
  assert.deepEqual((await db.all("SELECT id FROM items WHERE kind='calls' ORDER BY seq")).map(x=>x.id),['c1','c2']);
  const cs=await db.all('SELECT id,service,busy,ready,extra FROM connections ORDER BY service'); assert.deepEqual(cs.map(c=>[c.id,Number(c.busy),c.ready]),[['c-old2',0,true],['c-new',0,false]]);
  assert.equal((await db.one("SELECT n FROM hits")).n,3);
  try{await copyOld(async()=>old);assert.fail('again')}catch(e){assert.equal(e.status,409)}
  fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});
});
