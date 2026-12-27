/* eslint-disable @typescript-eslint/no-require-imports */
// Run after next build. Both server and browser Supabase traffic use local fixtures.
const assert = require('node:assert/strict')
const http = require('node:http')
const { chromium } = require('@playwright/test')
const roles = {
  super_admin: ['*'],
  manager: ['dashboard','reports','guests','rooms','occupancy','billing','staff','settings'],
  front_desk: ['dashboard','guests','occupancy','chatbot','reservations'],
  finance: ['billing','financial','reports'],
  housekeeping: ['housekeeping'],
  guest: ['chatbot','my_bookings'],
}
const routes = ['guests','rooms','expenses','reports/analytics','users','inventory','custom-room-types?includeInactive=true']
const expected = {
  super_admin: [1,1,1,1,1,1,1],
  manager: [1,1,1,1,0,0,1],
  front_desk: [1,1,0,0,0,0,0],
  finance: [0,0,1,1,0,0,0],
  housekeeping: [0,0,0,0,0,0,0],
  guest: [0,0,0,0,0,0,0],
}
const start = {super_admin:'dashboard',manager:'dashboard',front_desk:'dashboard',finance:'financial',housekeeping:'housekeeping',guest:'chatbot'}
const user = {id:'00000000-0000-4000-8000-000000000011',email:'role@example.test',email_confirmed_at:new Date().toISOString(),app_metadata:{},user_metadata:{},aud:'authenticated'}
let current
function fixture(url, accept='') {
  const {pathname,searchParams} = new URL(url)
  if (pathname==='/auth/v1/token') return {access_token:'local.fixture.only',refresh_token:'fixture',expires_in:3600,token_type:'bearer',user}
  if (pathname==='/auth/v1/user') return user
  if (pathname==='/auth/v1/admin/users') return {users:[user]}
  if (pathname.endsWith('/user_roles')) return [{user_id:user.id,role:{name:current,display_name:current,permissions:roles[current]}}]
  if (pathname.endsWith('/till')) return {shift:null,revision:0,entries:[],history:[]}
  if (pathname.endsWith('/desk_overview')) return {queue:[],audit:null,policy:{grace:60,departure:'12:00',hold:12,fee:0}}
  if (pathname.endsWith('/hotel_settings')) return {brand_name:'StayManager',property_info:{}}
  if (pathname.endsWith('/guests') && searchParams.has('user_id')) return [{id:user.id}]
  return accept.includes('vnd.pgrst.object') ? {} : []
}
async function run(){
  process.env.NODE_ENV='production'
  process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-only'
  const original = global.fetch
  global.fetch = async (input,opts)=>{
    const url = new URL(input.url || input)
    if(url.hostname==='127.0.0.1') return original(input,opts)
    if(!/^\/(rest|auth)\/v1\//.test(url.pathname)) throw Error('Unexpected external request')
    return Response.json(fixture(url,new Headers(opts?.headers || input.headers).get('accept')||''))
  }
  const app = require('next')({dev:false,hostname:'127.0.0.1'})
  await app.prepare()
  const server = http.createServer(app.getRequestHandler())
  await new Promise(done=>server.listen(0,'127.0.0.1',done))
  const base = 'http://127.0.0.1:'+server.address().port
  const browser = await chromium.launch({channel:process.env.TEST_BROWSER || 'chrome'})
  try {
    for (current of Object.keys(roles)){
      const page = await browser.newPage()
      page.setDefaultTimeout(10000)
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message.slice(0,140)))
      await page.route('**/*',route=>{
        const request=route.request(), url=request.url()
        if(url.startsWith(base+'/')) return route.continue()
        if(!/^\/(rest|auth)\/v1\//.test(new URL(url).pathname)) return route.abort()
        return route.fulfill({json:fixture(url,request.headers().accept),headers:{'access-control-allow-origin':'*'}})
      })
      await page.routeWebSocket('**/*',()=>{})
      await page.goto(base+'/login')
      await page.fill('#email',user.email)
      await page.fill('#password','fixture-only')
      await page.click('button[type=submit]')
      await page.waitForURL(base+'/'+start[current])
      const results=[]
      for(const path of routes) results.push((await page.request.get(base+'/api/'+path)).status())
      console.log(current,start[current],results.join(','),errors)
      assert.deepEqual(results,expected[current].map(v=>v?200:403))
      for(const [path,allowed] of [['guests',0],['financial',2],['roles',4]]){
        await page.goto(base+'/'+path,{waitUntil:'commit'})
        await page.waitForURL(base+'/'+(expected[current][allowed]?path:start[current]))
        if (expected[current][allowed]) await page.locator('h1').first().waitFor()
      }
      await page.goto(base+'/cashier',{waitUntil:'commit'})
      const operator=roles[current].some(p=>['billing','occupancy','*'].includes(p))
      await page.waitForURL(base+'/'+(operator?'cashier':start[current]))
      if(operator) await page.getByText('Drawer closed',{exact:true}).waitFor()
      assert.deepEqual(errors,[])
      await page.close()
    }
  } finally { await browser.close();server.close();await app.close() }
}
run().then(()=>process.exit(0),e=>{console.error(e.message.slice(0,550));process.exit(1)})
