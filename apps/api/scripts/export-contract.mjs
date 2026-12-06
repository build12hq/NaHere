import { readFile, writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module.js';
import { openApi } from '../dist/application.js';

const destination = new URL('../../../docs/', import.meta.url);
const catalog = JSON.parse(await readFile(new URL('endpoint-examples.json', destination), 'utf8'));
process.env.DATABASE_URL = 'postgresql://fixture@127.0.0.1:1/disposable';
process.env.JWT_ACCESS_SECRET = 'contract-generator-synthetic-fixture-not-a-secret';
process.env.NODE_ENV = 'test';
const app = await NestFactory.create(AppModule, { logger: false });
app.setGlobalPrefix('api/v1');
const document = openApi(app);
await app.close();
const fixtureKeys = new Set(catalog.operations.map(row => row.method + ' ' + row.path));
const errorSchema = {
  type: 'object', required: ['error'], properties: {
    error: { type: 'object', required: ['code','message','requestId'], properties: {
      code: {type:'string'}, message: {type:'string'}, requestId: {type:'string',format:'uuid'},
      fieldErrors: {type:'object', additionalProperties:{type:'array', items:{type:'string'}}},
    } },
  },
};
function schema(value) {
  if (value === null) return { nullable: true };
  if (Array.isArray(value)) return { type: 'array', items: value.length ? schema(value[0]) : {} };
  if (typeof value === 'object') return { type: 'object', properties: Object.fromEntries(Object.entries(value).map(([name, child]) => [name, schema(child)])) };
  return { type: typeof value };
}
const item = [];
for (const row of catalog.operations) {
  const operationPath = '/api/v1' + (row.path === '/' ? '' : row.path);
  const methods = document.paths[operationPath] ?? document.paths[operationPath + '/'];
  const operation = methods?.[row.method.toLowerCase()];
  if (!operation) throw new Error('Example without implemented operation: ' + row.method + ' ' + operationPath);
  operation.description = row.action + '. Access: ' + row.actor + '. See FRONTEND_INTEGRATION.md.';
  operation.parameters ??= [];
  for (const name of [...row.path.matchAll(/\{(\w+)\}/g)].map(match => match[1])) {
    if (!operation.parameters.some(param => param.in === 'path' && param.name === name)) {
      operation.parameters.push({ in:'path', name, required:true, schema:{type:'string'} });
    }
  }
  for (const [name] of new URLSearchParams(row.query)) {
    if (name === 'limit') operation.parameters.push({in:'query', name:'cursor', schema:{type:'string',format:'uuid'}});
    operation.parameters.push({in:'query', name, required:name !== 'limit', schema:name === 'limit'
      ? {type:'integer',minimum:1,maximum:100,default:20} : {type:'string'}});
  }
  if (row.method === 'POST' && /^\/addresses(?:$|\/\{id\}\/shares\/(links|direct)$)/.test(row.path)) {
    operation.parameters.push({in:'header', name:'Idempotency-Key', schema:{type:'string',minLength:8,maxLength:128}});
  }
  if (row.body && operation.requestBody?.content?.['application/json']) operation.requestBody.content['application/json'].example = row.body;
  const mime = typeof row.response === 'string' ? 'text/plain' : 'application/json';
  if (row.status !== 204) operation.responses[row.status] = {
    description: 'Successful request',
    content: { [mime]: { schema: schema(row.response), example: row.response } },
  };
  const errors = new Set([429, ...row.errors]);
  if (row.body || row.query) errors.add(400);
  if (['bearer','bearer+csrf','owner','admin'].includes(row.actor)) errors.add(401);
  for (const status of errors) {
    operation.responses[status] = { description: 'Request failed', content: {
      'application/json': row.path === '/health' && status === 503
        ? {schema: schema(row.response), example:{...row.response,status:'error',database:'unavailable'}} : {schema: errorSchema},
    } };
  }
  const headers = [];
  if (['bearer','bearer+csrf','owner','admin'].includes(row.actor)) headers.push({key:'Authorization',value:'Bearer {{accessToken}}'});
  if (['csrf','cookie','bearer+csrf'].includes(row.actor)) headers.push({key:'Origin',value:'{{webOrigin}}'},{key:'X-NaHere-CSRF',value:'1'});
  if (row.body) headers.push({key:'Content-Type',value:'application/json'});
  if (operation.parameters.some(param => param.name === 'Idempotency-Key')) headers.push({key:'Idempotency-Key',value:'{{$guid}}'});
  let path = row.path === '/' ? '' : row.path;
  if (path.includes('landmarks')) path = path.replace('{child}', '{landmarkId}');
  const entry = { name: row.method + ' ' + row.path, request: {
    method:row.method, header: headers, url:'{{baseUrl}}' + path.replace(/\{(\w+)\}/g,'{{$1}}') + row.query,
    ...(row.body ? {body:{mode:'raw',raw:JSON.stringify(row.body,null,2)}} : {}),
  }};
  if (['/auth/login','/auth/register','/auth/refresh'].includes(row.path)) entry.event = [{listen:'test',script:{
    type:'text/javascript',exec:['if (pm.response.code < 300) pm.collectionVariables.set("accessToken", pm.response.json().data.accessToken);'],
  }}];
  item.push(entry);
}
for (const [path, methods] of Object.entries(document.paths)) {
  for (const method of Object.keys(methods)) {
    const key = method.toUpperCase() + ' ' + (path.replace(/^\/api\/v1/, '') || '/');
    if (!fixtureKeys.has(key)) throw new Error('Implemented operation without fixture: ' + key);
  }
}
await writeFile(new URL('openapi.json',destination),JSON.stringify(document,null,2)+'\n');
await writeFile(new URL('NaHere.postman_collection.json',destination),JSON.stringify({
  info:{name:'NaHere API',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'}, item,
  variable:[{key:'baseUrl',value:'http://localhost:4000/api/v1'},{key:'webOrigin',value:'http://localhost:3000'},
    {key:'accessToken',value:''},...Object.entries(catalog.parameters).map(([key,value]) => ({key,value})),
    {key:'landmarkId',value:'00000000-0000-4000-8000-000000000004'}],
},null,2)+'\n');
console.log(`Exported ${item.length} implemented operations`);
