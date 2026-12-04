/* SL Hours dashboard. All authorization is enforced by Supabase RPCs and RLS. */
window.initSLHours = async function(client, user) {
 const root=document.getElementById('sl-hours'); if(!root)return;
 const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
 const add=(p,...nodes)=>{p.append(...nodes);return p};
 const field=(label,type='text',value='')=>{const w=el('label',label,'block text-sm font-medium space-y-1');const i=el(type==='textarea'?'textarea':'input',null,'form-input w-full');if(type!=='textarea')i.type=type;i.value=value??'';w.append(i);return [w,i]};
 const select=(label,opts,value)=>{const w=el('label',label,'block text-sm font-medium space-y-1'),i=el('select',null,'form-input w-full');for(const [v,t] of opts){const o=el('option',t);o.value=v;i.append(o)}i.value=value;w.append(i);return [w,i]};
 const button=(text,fn)=>{const b=el('button',text,'px-4 py-2 rounded-xl bg-sky-700 text-white font-semibold hover:bg-sky-800 disabled:opacity-50');b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){notice.textContent=e.message||String(e);notice.className='text-red-700 text-sm break-words'}finally{b.disabled=false}};return b};
 const rpc=async(n,args)=>{const {data,error}=await client.rpc('sl_'+n,args);if(error)throw error;return data};
 const check=r=>{if(r.error)throw r.error;return r.data};
 const card=()=>el('div',null,'bg-white/90 border border-slate-200 rounded-2xl p-5 space-y-3 min-w-0');
 const heading=(t)=>el('h3',t,'text-xl font-bold text-slate-900');
 const notice=el('p','','text-sm text-slate-600');notice.setAttribute('role','status');
 let membership,year=new Date().getFullYear()-(new Date().getMonth()<8?1:0), division='all', status='all', page=0, search='', directoryPage=0, directorySearch='', mine=false, editor=null;
 const loadMember=async()=>check(await client.from('sl_memberships').select('*').eq('user_id',user.id).maybeSingle());
 const showProof=async(p,target)=>{const {data,error}=await client.storage.from('sl-proofs').createSignedUrl(p,120);if(error)throw error;const a=el('a','Open image','text-sky-700 underline');a.href=data.signedUrl;a.target='_blank';a.rel='noopener noreferrer';const img=el('img',null,'max-h-48 rounded-lg object-contain');img.src=data.signedUrl;img.alt='Application evidence';a.append(img);target.append(a)};
 const listQuery=()=>{let q=client.from('sl_applications').select('*',{count:'exact'}).eq('academic_year',year).order('created_at',{ascending:false}).order('id',{ascending:false});if(mine)q=q.eq('user_id',user.id);if(division!=='all')q=q.eq('division',division);if(status!=='all')q=q.eq('status',status);return q};
 const render=async()=>{
  root.replaceChildren();add(root,el('p','SINGULARITY LAB / SERVICE LEARNING','text-xs tracking-widest uppercase text-sky-700'),el('h2','SL Hours & Membership','text-3xl font-bold'),notice);
  membership=await loadMember();
  if(!membership){const c=card(),[cw,ci]=field('Class (grade-number)','text');ci.placeholder='9-1';const [pw,pi]=field('Division passcode','password');pi.autocomplete='off';const pending=sessionStorage.getItem('sl_join_class');if(pending)ci.value=pending;
   add(c,heading('Join Singularity Lab'),el('p','Already a member? Enter your class and your division’s passcode to activate membership.'),cw,pw,button('Activate membership',async()=>{const r=await rpc('join_member',{p_class:ci.value.trim(),p_passcode:pi.value});pi.value='';if(r!=='ok')throw Error(r);sessionStorage.removeItem('sl_join_class');notice.textContent='Membership activated.';await render()}));root.append(c);return}
  if(!membership.active){root.append(el('p','Your membership is inactive. Contact the Supreme Manager.'));return}
  const supreme=membership.role==='supreme', submit=supreme||membership.role==='member', review=supreme||membership.role==='manager';
  root.append(el('p',membership.role.toUpperCase()+' • '+(supreme?'Both divisions':membership.division==='middle'?'Middle School':'High School')+' • '+membership.class_name,'text-sky-700 font-semibold'));
  const [yw,yi]=field('Academic year starts (September)','number',year);yi.min='2000';yi.max='2100';yi.onchange=()=>{year=Number(yi.value);page=0;render().catch(fail)};root.append(yw);
  if(submit){
   let total=0, count=0, offset=0;do{const result=await client.from('sl_applications').select('approved_hours').eq('user_id',user.id).eq('academic_year',year).eq('status','approved').range(offset,offset+499);const rows=check(result);total+=rows.reduce((s,r)=>s+Number(r.approved_hours),0);count=rows.length;offset+=count}while(count===500);
   const summary=card();add(summary,el('p','My approved SL hours • '+year+'–'+(year+1),'text-sm text-slate-600'),el('p',total.toFixed(2)+' h','text-4xl font-bold text-emerald-700'),button('New application',()=>{editor={};return render()}));root.append(summary);
   if(editor){const a=editor,c=card(),[nw,ni]=field('Activity name','text',a.activity_name),[dw,di]=field('Description','textarea',a.description),[tw,ti]=field('Activity date','date',a.activity_date||new Date().toLocaleDateString('en-CA')),[hw,hi]=field('Requested hours','number',a.requested_hours),[fw,fi]=field('Proof images (1–5, max 5 MB each)','file');hi.step='0.01';hi.min='0.01';fi.multiple=true;fi.accept='image/jpeg,image/png,image/webp,image/gif';
    let keep=[...(a.proof_paths||[])];const retained=el('div',null,'space-y-1');for(const [i,path] of keep.entries()){const label=el('label',' Keep existing image '+(i+1),'block text-sm');const cb=el('input');cb.type='checkbox';cb.checked=true;cb.onchange=()=>{keep=cb.checked?[...keep,path]:keep.filter(x=>x!==path)};label.prepend(cb);retained.append(label)}
    add(c,heading(a.status==='pending'?'Edit pending application':a.status==='rejected'?'Resubmit rejected application':'New SL application'),nw,dw,tw,hw,retained,fw,button('Submit application',async()=>{
      const files=[...fi.files],types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'};
      if(!ni.value.trim()||ni.value.trim().length>150||!di.value.trim()||di.value.trim().length>5000||!ti.value||!(Number(hi.value)>0)||Number(hi.value)>1000)throw Error('Complete all activity fields and enter valid hours.');
      if(files.length+keep.length<1||files.length+keep.length>5||files.some(f=>!types[f.type]||f.size>5242880||!f.size))throw Error('Provide 1–5 supported images, each at most 5 MB.');
      const id=a.status==='pending'?a.id:crypto.randomUUID(),paths=[...keep];
      for(const f of files){const path=user.id+'/'+id+'/'+crypto.randomUUID()+'.'+types[f.type];check(await client.storage.from('sl-proofs').upload(path,f,{contentType:f.type,upsert:false}));paths.push(path)}
      await rpc('save_application',{p_id:id,p_name:ni.value,p_description:di.value,p_date:ti.value,p_hours:Number(hi.value),p_paths:paths,p_version:a.status==='pending'?a.version:null,p_previous:a.status==='rejected'?a.id:null});editor=null;notice.textContent='Application submitted.';page=0;await render()
    }),button('Cancel',()=>{editor=null;return render()}));root.append(c)}
  }
  if(review){const controls=card();add(controls,heading('Application review grid'));if(supreme){const [w,i]=select('View',['all','mine'].map(x=>[x,x==='all'?'All applicants':'My applications']),mine?'mine':'all');i.onchange=()=>{mine=i.value==='mine';page=0;render().catch(fail)};controls.append(w);const [d,di]=select('Division',[['all','Both divisions'],['middle','Middle School'],['high','High School']],division);di.onchange=()=>{division=di.value;page=0;render().catch(fail)};controls.append(d)}root.append(controls)}
  const [sw,si]=select('Application status',[['all','All statuses'],['pending','Pending'],['approved','Approved'],['rejected','Not approved']],status);si.onchange=()=>{status=si.value;page=0;render().catch(fail)};root.append(sw);
  const result=await listQuery().range(page*24,page*24+23),apps=check(result),grid=el('div',null,'grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4');root.append(grid);
  if(!apps.length)grid.append(el('p','No applications match the selected filters.'));
  for(const a of apps){const c=card();add(c,el('p',a.status==='rejected'?'NOT APPROVED':a.status.toUpperCase(),a.status==='approved'?'font-bold text-emerald-700':a.status==='rejected'?'font-bold text-red-700':'font-bold text-amber-700'),heading(a.activity_name),el('p',a.applicant_name+' • '+a.class_name+' • '+(a.division==='middle'?'Middle School':'High School'),'text-sm text-slate-600'),el('p',a.activity_date+' • Requested '+a.requested_hours+' h'+(a.approved_hours!=null?' • Approved '+a.approved_hours+' h':''),'font-semibold'),el('p',a.description,'whitespace-pre-wrap break-words'),el('p',a.reason?'Reason: '+a.reason:'','text-sm whitespace-pre-wrap break-words'));
   const proof=el('div',null,'grid grid-cols-2 gap-2');add(c,button('View evidence ('+a.proof_paths.length+')',async()=>{proof.replaceChildren();for(const p of a.proof_paths)await showProof(p,proof)}),proof);
   if(submit&&a.user_id===user.id&&['pending','rejected'].includes(a.status))c.append(button(a.status==='pending'?'Edit':'Resubmit',()=>{editor=a;return render()}));
   if(review&&(supreme||a.user_id!==user.id)&&(a.status==='pending'||supreme)){const [w,h]=field('Approved hours','number',a.approved_hours??a.requested_hours),[rw,r]=field('Rejection reason (optional)','textarea',a.reason);h.step='0.01';add(c,w,rw,button('Approve',()=>decide(a,'approved',Number(h.value),null)),button('Not approved',()=>decide(a,'rejected',null,r.value)));if(supreme&&a.status!=='pending')c.append(button('Reopen as pending',()=>decide(a,'pending',null,null)))}
   grid.append(c)
  }
  const nav=el('div',null,'flex gap-3 items-center');if(page>0)nav.append(button('Previous',()=>{page--;return render()}));nav.append(el('span','Page '+(page+1)+' • '+result.count+' records'));if((page+1)*24<result.count)nav.append(button('Next',()=>{page++;return render()}));root.append(nav);
  if(supreme){const admin=card();admin.append(heading('Supreme Manager • Administration'));
   for(const d of ['middle','high']){const [w,i]=field((d==='middle'?'Middle School':'High School')+' new passcode','password');i.autocomplete='new-password';add(admin,w,button('Rotate '+d+' school passcode',async()=>{if(!confirm('Replace the '+d+' school registration passcode?'))return;await rpc('set_passcode',{p_division:d,p_passcode:i.value});i.value='';notice.textContent='Passcode updated.'}))}
   const [w,i]=field('Search verified users by name, email or class','search',directorySearch);add(admin,w,button('Search',()=>{directorySearch=i.value;directoryPage=0;return render()}));
   const users=await rpc('directory',{p_search:directorySearch,p_offset:directoryPage*50});
   for(const u of users){const c=card();add(c,el('p',u.display_name||u.email,'font-bold'),el('p',u.email,'text-sm break-all'));if(u.role==='supreme'){c.append(el('p','Supreme Manager'));admin.append(c);continue}const [cw,ci]=field('Class','text',u.class_name),[rw,ri]=select('Role',[['member','Member'],['manager','Manager']],u.role||'member'),[aw,ai]=select('Membership',[['true','Active'],['false','Inactive']],u.active?'true':'false');add(c,cw,rw,aw,button('Save membership',async()=>{await rpc('set_member',{p_user:u.user_id,p_role:ri.value,p_class:ci.value.trim(),p_active:ai.value==='true'});notice.textContent='Membership updated.';await render()}));admin.append(c)}
   if(directoryPage>0)admin.append(button('Previous users',()=>{directoryPage--;return render()}));if(users.length===50)admin.append(button('Next users',()=>{directoryPage++;return render()}));root.append(admin)
  }
 };
 const decide=async(a,s,h,r)=>{if(!confirm('Confirm '+s+' decision?'))return;await rpc('review_application',{p_id:a.id,p_status:s,p_hours:h,p_reason:r,p_version:a.version});notice.textContent='Decision saved.';await render()};
 const fail=e=>{notice.textContent='SL Hours unavailable: '+(e.message||String(e));notice.className='text-red-700 text-sm';if(!root.contains(notice))root.append(notice)};
 try{await render()}catch(e){fail(e)}
};
