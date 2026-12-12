import { body, json } from './auth.mjs';
import { readModel3, evaluatePlanning, createChangeset, getChangeset, updateChangeset, previewChangeset, applyChangeset, applyMetadataCommands } from './planning-command-service.mjs';

export async function handlePlanningDomain(request,db,user){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  if(path==='/api/planning'&&method==='GET'&&url.searchParams.get('model')==='3')return json(readModel3(db,user));
  if(path==='/api/planning/evaluate'&&method==='POST')return json(evaluatePlanning(db,user,await body(request,65536)));
  if(path==='/api/planning/commands'&&method==='POST')return json(applyMetadataCommands(db,user,await body(request,65536)));
  if(path==='/api/planning/changesets'&&method==='POST')return json(createChangeset(db,user,await body(request,65536)),201);
  const match=path.match(/^\/api\/planning\/changesets\/([a-zA-Z0-9-]+)(?:\/(preview|apply))?$/);
  if(!match)return null;
  if(!match[2]&&method==='GET')return json(getChangeset(db,user,match[1]));
  if(!match[2]&&method==='PUT')return json(updateChangeset(db,user,match[1],await body(request,65536)));
  if(match[2]&&method==='POST')return json((match[2]==='preview'?previewChangeset:applyChangeset)(db,user,match[1],await body(request,65536)));
  return null;
}
