/* SL Hours dashboard. All authorization is enforced by Supabase RPCs and RLS. */
window.initSLHours = async function(client, user) {
 const root=document.getElementById('sl-hours'); if(!root)return;
 const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n};
 const add=(p,...nodes)=>{p.append(...nodes);return p};
 const field=(label,type='text',value='')=>{const w=el('label',label,'block text-sm font-medium space-y-1');const i=el(type==='textarea'?'textarea':'input',null,'form-input w-full');if(type!=='textarea')i.type=type;i.value=value??'';w.append(i);return [w,i]};
 const select=(label,opts,value)=>{const w=el('label',label,'block text-sm font-medium space-y-1'),i=el('select',null,'form-input w-full');for(const [v,t] of opts){const o=el('option',t);o.value=v;i.append(o)}i.value=value;w.append(i);return [w,i]};
 const button=(text,fn)=>{const b=el('button',text,'px-4 py-2 rounded-xl bg-sky-700 text-white font-semibold hover:bg-sky-800 disabled:opacity-50');b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){(dialogNotice||notice).textContent=e.message||String(e);(dialogNotice||notice).className='text-red-700 text-sm break-words'}finally{b.disabled=false}};return b};
 const rpc=async(n,args)=>{const {data,error}=await client.rpc('sl_'+n,args);if(error)throw error;return data};
 const check=r=>{if(r.error)throw r.error;return r.data};
 const card=()=>el('div',null,'sl-panel');
 const quiet=(text,fn)=>{const b=button(text,fn);b.className='sl-secondary';return b};
 const action=(text,fn)=>{const b=button(text,fn);b.className='sl-primary';return b};
 const pill=(status)=>el('span',status==='rejected'?'Not approved':status[0].toUpperCase()+status.slice(1),'sl-status sl-status-'+status);
 const closeDialog=()=>{if(dialog){const old=dialog;dialog=null;dialogNotice=null;old.remove()}};
 const openDialog=(title,body)=>{closeDialog();dialog=el('dialog',null,'sl-dialog');const top=el('div',null,'sl-dialog-head');const x=quiet('Close',()=>{editor=null;closeDialog()});x.setAttribute('aria-label','Close dialog');add(top,heading(title),x);dialogNotice=el('p','','text-sm text-red-700');dialogNotice.setAttribute('role','alert');add(dialog,top,dialogNotice,body);dialog.setAttribute('aria-label',title);const currentDialog=dialog;dialog.addEventListener('close',()=>{if(dialog===currentDialog){currentDialog.remove();dialog=null;dialogNotice=null;editor=null}},{once:true});document.getElementById('account-center').append(dialog);dialog.showModal()};
 const short=(v,n=110)=>v.length>n?v.slice(0,n)+'…':v;
 const heading=(t)=>el('h3',t,'text-xl font-bold text-slate-900');
 const notice=el('p','','text-sm text-slate-600');notice.setAttribute('role','status');
 let membership,tab='profile',dialog=null,dialogNotice=null,year=new Date().getFullYear()-(new Date().getMonth()<8?1:0), division='all', personalDivision=null, projectFilter='all', applicant=null, applicantDivision=null, applicantSearch='', applicantPage=0, projects=[], status='all', page=0, directoryPage=0, directorySearch='', editor=null;
 const program=d=>d==='high'?'CAS':'SL';
 const profile=document.getElementById('account-profile'),nav=document.getElementById('account-nav'),identity=document.getElementById('account-membership');
 const roleLabel=m=>!m||!m.active?'User':m.role==='supreme'?'Supreme Manager':['manager','comanager'].includes(m.role)?(m.division==='high'?'High School':'Middle School')+' '+(m.role==='comanager'?'Co-manager':'Manager'):'Member';
 const loadMember=async()=>check(await client.from('sl_memberships').select('*').eq('user_id',user.id).maybeSingle());
 const projectName=a=>a.sl_projects?.name||projects.find(p=>p.id===a.project_id)?.name||(a.project_id?'Project':'Others');
 const loadProjects=async()=>{let rows=[],offset=0;while(true){const batch=check(await client.from('sl_projects').select('id,division,name').order('name').order('id').range(offset,offset+499));rows.push(...batch);if(batch.length<500)return rows;offset+=batch.length}};
 const projectOptions=(d,all=false)=>[...(all?[['all','All projects']]:[['','Choose a project']]),['others','Others'],...projects.filter(p=>d==='all'||p.division===d).map(p=>[p.id,p.name+(d==='all'?' · '+program(p.division):'')])];
 const showProof=async(p,target)=>{const {data,error}=await client.storage.from('sl-proofs').createSignedUrl(p,120);if(error)throw error;const a=el('a','Open image','text-sky-700 underline');a.href=data.signedUrl;a.target='_blank';a.rel='noopener noreferrer';const img=el('img',null,'max-h-48 rounded-lg object-contain');img.src=data.signedUrl;img.alt='Application evidence';a.append(img);target.append(a)};
 const listQuery=()=>{let q=client.from('sl_applications').select('*,sl_projects(name)',{count:'exact'}).eq('academic_year',year).order('created_at',{ascending:false}).order('id',{ascending:false});if(tab==='mine')q=q.eq('user_id',user.id).eq('division',personalDivision||membership.division);if(tab==='review'){const scope=membership.role==='supreme'?division:membership.division;if(scope!=='all')q=q.eq('division',scope);if(applicant)q=q.eq('user_id',applicant.user_id);if(projectFilter==='others')q=q.is('project_id',null);else if(projectFilter!=='all')q=q.eq('project_id',projectFilter)}if(status!=='all')q=q.eq('status',status);return q};
 const render=async()=>{
  closeDialog();root.replaceChildren();root.append(notice);
  membership=await loadMember();
  const active=!!membership?.active, supreme=active&&membership.role==='supreme', submit=active&&(supreme||['member','comanager'].includes(membership.role)), review=active&&(supreme||['manager','comanager'].includes(membership.role)), label=program(membership?.division);
  identity.textContent=roleLabel(membership)+(active?' · Class '+membership.class_name+' · '+(supreme?'Both divisions':membership.division==='high'?'High School · CAS':'Middle School · SL'):'');
  const tabs=[['profile','Profile']];if(submit)tabs.push(['mine','My '+label+' hours']);if(review)tabs.push(['review',supreme?'SL / CAS Management':label+' Management']);
  if(!tabs.some(t=>t[0]===tab))tab='profile';
  nav.replaceChildren();for(const [id,title] of tabs){const b=quiet(title,()=>{tab=id;page=0;status='all';projectFilter='all';applicant=null;editor=null;return render()});b.className='sl-tab'+(tab===id?' is-active':'');b.setAttribute('aria-current',tab===id?'page':'false');nav.append(b)}
  profile.hidden=tab!=='profile';root.hidden=tab==='profile';
  const oldJoin=profile.querySelector('.sl-join-entry');if(oldJoin)oldJoin.remove();
  if(tab==='profile'){
   if(!membership){const entry=el('div',null,'sl-join-entry');const copy=el('div');add(copy,heading('Singularity Lab membership'),el('p','Already a member? Activate your SL or CAS access.','sl-muted'));add(entry,copy,action('Join Singularity Lab',joinDialog));profile.append(entry)}
   else if(!active){const entry=el('p','Your account has regular website access. Contact the Supreme Manager about membership.','sl-muted sl-join-entry');profile.append(entry)}
   return
  }
  projects=await loadProjects();
  if(tab==='mine'||tab==='review'){const current=new Date().getFullYear()-(new Date().getMonth()<8?1:0);const years=Array.from({length:Math.max(6,current-year+1)},(_,i)=>[String(current-i),String(current-i)+'–'+String(current-i+1)]);if(!years.some(y=>y[0]===String(year)))years.push([String(year),String(year)+'–'+String(year+1)]);
  const [yw,yi]=select('Academic year',years,String(year));yi.onchange=()=>{year=Number(yi.value);page=0;applicantPage=0;render().catch(fail)};const filters=el('div',null,'sl-filters');filters.append(yw);root.append(filters);
  if(tab==='mine'&&submit){
   const ownDivision=personalDivision||membership.division, ownLabel=program(ownDivision);
   if(supreme){const [pd,pdi]=select('Programme',[['middle','Middle School · SL'],['high','High School · CAS']],ownDivision);pdi.onchange=()=>{personalDivision=pdi.value;page=0;editor=null;render().catch(fail)};filters.append(pd)}else{const history=quiet('View '+program(ownDivision==='high'?'middle':'high')+' history',()=>{personalDivision=ownDivision==='high'?'middle':'high';page=0;editor=null;return render()});filters.append(history)}
   let total=0, count=0, offset=0;do{const result=await client.from('sl_applications').select('approved_hours').eq('user_id',user.id).eq('division',ownDivision).eq('academic_year',year).eq('status','approved').range(offset,offset+499);const rows=check(result);total+=rows.reduce((s,r)=>s+Number(r.approved_hours),0);count=rows.length;offset+=count}while(count===500);
   const summary=el('div',null,'sl-summary');const metric=el('div');add(metric,el('p','Approved '+ownLabel+' hours','sl-eyebrow'),el('p',total.toFixed(2)+' h','sl-total'));summary.append(metric);if(ownDivision===membership.division)summary.append(action('+ New '+label+' application',()=>{editor={};return render()}));root.append(summary);
   if(editor){const a=editor,c=card(),[nw,ni]=field('Activity name','text',a.activity_name),[dw,di]=field('Description','textarea',a.description),[tw,ti]=field('Activity date','date',a.activity_date||new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)),[hw,hi]=field('Requested hours','number',a.requested_hours),[fw,fi]=field('Proof images (1–5, max 5 MB each)','file');hi.step='0.01';hi.min='0.01';fi.multiple=true;fi.accept='image/jpeg,image/png,image/webp,image/gif';
    const formDivision=a.status==='pending'?a.division:membership.division;
    const [projWrap,proj]=select('Project',projectOptions(formDivision),a.status?(a.project_id||'others'):'');proj.required=true;
    let keep=[...(a.proof_paths||[])];const retained=el('div',null,'space-y-1');for(const [i,path] of keep.entries()){const label=el('label',' Keep existing image '+(i+1),'block text-sm');const cb=el('input');cb.type='checkbox';cb.checked=true;cb.onchange=()=>{keep=cb.checked?[...keep,path]:keep.filter(x=>x!==path)};label.prepend(cb);retained.append(label)}
    add(c,projWrap,nw,dw,tw,hw,retained,fw,action('Submit application',async()=>{
      const files=[...fi.files],types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'};
      if(!proj.value)throw Error('Choose a project or Others.');
      if(!ni.value.trim()||ni.value.trim().length>150||!di.value.trim()||di.value.trim().length>5000||!ti.value||!(Number(hi.value)>0)||Number(hi.value)>1000)throw Error('Complete all activity fields and enter valid hours.');
      if(files.length+keep.length<1||files.length+keep.length>5||files.some(f=>!types[f.type]||f.size>5242880||!f.size))throw Error('Provide 1–5 supported images, each at most 5 MB.');
      const id=a.status==='pending'?a.id:crypto.randomUUID(),paths=[...keep];
      for(const f of files){const path=user.id+'/'+id+'/'+crypto.randomUUID()+'.'+types[f.type];check(await client.storage.from('sl-proofs').upload(path,f,{contentType:f.type,upsert:false}));paths.push(path)}
      await rpc('save_project_application',{p_project:proj.value==='others'?null:proj.value,p_id:id,p_name:ni.value,p_description:di.value,p_date:ti.value,p_hours:Number(hi.value),p_paths:paths,p_version:a.status==='pending'?a.version:null,p_previous:a.status==='rejected'?a.id:null});editor=null;notice.textContent='Application submitted.';year=Number(ti.value.slice(0,4))-(Number(ti.value.slice(5,7))<9?1:0);page=0;await render()
    }),quiet('Cancel',()=>{editor=null;closeDialog()}));openDialog(a.status==='pending'?'Edit application':a.status==='rejected'?'Resubmit application':'New '+label+' application',c)}
  }
  if(tab==='review'&&supreme){const [d,di]=select('Division',[['all','Both divisions'],['middle','Middle School · SL'],['high','High School · CAS']],division);di.onchange=()=>{division=di.value;page=0;projectFilter='all';applicant=null;render().catch(fail)};filters.append(d)}
  if(tab==='review'){
   const toolbar=el('div',null,'sl-management-tools');const section=el('div');add(section,heading('Management workspace'),el('p','Browse applications by project, status or applicant.','sl-muted'));const actions=el('div',null,'sl-tool-actions');
   add(actions,quiet('Applicants',()=>openApplicants()),action('+ Project',()=>openProject()));if(supreme)add(actions,quiet('Manage users',()=>openUsers()),quiet('Passcodes',()=>openPasscodes()));
   add(toolbar,section,actions);root.insertBefore(toolbar,filters);
   const scope=supreme?division:membership.division;
   const [pw,pi]=select('Project',projectOptions(scope,true),projectFilter);pi.onchange=()=>{projectFilter=pi.value;page=0;render().catch(fail)};filters.append(pw);
   if(applicant){let requested=0,approved=0,pending=0,offset=0;while(true){const batch=check(await client.from('sl_applications').select('requested_hours,approved_hours,status').eq('user_id',applicant.user_id).eq('division',applicant.division).eq('academic_year',year).order('id').range(offset,offset+499));for(const a of batch){requested+=Number(a.requested_hours);if(a.status==='approved')approved+=Number(a.approved_hours);if(a.status==='pending')pending+=Number(a.requested_hours)}if(batch.length<500)break;offset+=batch.length}Object.assign(applicant,{requested,approved,pending});const banner=el('div',null,'sl-summary');const info=el('div');add(info,heading(applicant.display_name),el('p','Class '+applicant.class_name+' · '+program(applicant.division),'sl-muted'),el('p','Applied '+Number(applicant.requested).toFixed(2)+' h · Approved '+Number(applicant.approved).toFixed(2)+' h · Pending '+Number(applicant.pending).toFixed(2)+' h','font-semibold'));add(banner,info,quiet('Clear applicant',()=>{applicant=null;page=0;return render()}));root.append(banner)}
  }
  const [sw,si]=select('Status',[['all','All statuses'],['pending','Pending'],['approved','Approved'],['rejected','Not approved']],status);si.onchange=()=>{status=si.value;page=0;render().catch(fail)};filters.append(sw);
  root.append(heading(tab==='review'?(supreme?'SL / CAS applications':label+' applications'):program(personalDivision||membership.division)+' application history'));
  const result=await listQuery().range(page*24,page*24+23),apps=check(result),grid=el('div',null,'sl-grid');root.append(grid);
  if(!apps.length)grid.append(el('p','No applications match the selected filters.'));
  for(const a of apps){
   const c=card(),top=el('div',null,'sl-card-top');add(top,pill(a.status),el('span',a.activity_date,'sl-muted'));
   add(c,top,heading(a.activity_name),el('p',a.applicant_name+' · '+a.class_name+(tab==='review'?' · '+(a.division==='middle'?'MS · SL':'HS · CAS'):''),'sl-muted'),el('p','Project: '+projectName(a),'sl-muted'),el('p',short(a.description),'sl-preview'));
   const bottom=el('div',null,'sl-card-bottom');add(bottom,el('strong',(a.approved_hours??a.requested_hours)+' h'+(a.status==='approved'?' approved':' requested')),quiet(tab==='review'&&membership.role!=='comanager'&&a.status==='pending'?'Review':'View details',()=>showDetails(a)));c.append(bottom);grid.append(c)
  }
  const nav=el('div',null,'flex gap-3 items-center');if(page>0)nav.append(button('Previous',()=>{page--;return render()}));nav.append(el('span','Page '+(page+1)+' • '+result.count+' records'));if((page+1)*24<result.count)nav.append(button('Next',()=>{page++;return render()}));root.append(nav);}
 };
 const joinDialog=()=>{
  const c=el('div',null,'sl-detail'),[cw,ci]=field('Class (grade-number)','text');ci.placeholder='9-1';const [pw,pi]=field('Division passcode','password');pi.autocomplete='off';const pending=sessionStorage.getItem('sl_join_class');if(pending)ci.value=pending;
  add(c,el('p','Enter your class and division passcode to activate membership.','sl-muted'),cw,pw,action('Activate membership',async()=>{const r=await rpc('join_member',{p_class:ci.value.trim(),p_passcode:pi.value});pi.value='';if(r!=='ok')throw Error(r);sessionStorage.removeItem('sl_join_class');notice.textContent='Membership activated.';tab='mine';await render()}));openDialog('Join Singularity Lab',c)
 };
 const openProject=()=>{
  const supreme=membership.role==='supreme',c=el('div',null,'sl-detail');
  const [dw,di]=select('Division',[['high','High School · CAS'],['middle','Middle School · SL']],supreme?(division==='all'?'high':division):membership.division);di.disabled=!supreme;
  const [w,i]=field('Project name');i.maxLength=100;i.placeholder='Enter project name';
  add(c,el('p','New projects become available to members in the selected division. Others is always available.','sl-muted'),dw,w,action('Create project',async()=>{if(!i.value.trim())throw Error('Enter a project name.');const id=await rpc('create_project',{p_division:di.value,p_name:i.value.trim()});notice.textContent='Project created.';division=di.value;projectFilter=id;applicant=null;status='all';page=0;await render()}));openDialog('Create project',c)
 };
 const openApplicants=async()=>{
  const supreme=membership.role==='supreme',c=el('div',null,'sl-detail'),controls=el('div',null,'sl-filters');const scope=supreme?(applicantDivision||(division==='all'?'high':division)):membership.division;
  if(supreme){const [w,i]=select('Division',[['high','High School · CAS'],['middle','Middle School · SL']],scope);i.onchange=()=>{applicantDivision=i.value;applicantPage=0;openApplicants().catch(fail)};controls.append(w)}
  const [w,i]=field('Search name or class','search',applicantSearch);controls.append(w);const search=()=>{applicantSearch=i.value;applicantPage=0;return openApplicants()};i.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search().catch(fail)}});controls.append(quiet('Search',search));
  add(c,el('p',program(scope)+' · '+year+'–'+(year+1)+' · Applied hours include rejected records.','sl-muted'),controls);
  const rows=await rpc('applicant_directory',{p_division:scope,p_year:year,p_search:applicantSearch,p_offset:applicantPage*50});
  const directory=el('div',null,'sl-directory');
  for(const u of rows){const line=el('div',null,'sl-directory-row'),id=el('div'),stats=el('div');add(id,el('strong',u.display_name),el('p','Class '+u.class_name,'sl-muted'));add(stats,el('strong',Number(u.requested).toFixed(2)+' h applied'),el('p',Number(u.approved).toFixed(2)+' h approved · '+u.application_count+' applications','sl-muted'));add(line,id,stats,quiet('View',()=>{applicant={...u,division:scope};division=scope;tab='review';projectFilter='all';status='all';page=0;return render()}));directory.append(line)}
  if(!rows.length)directory.append(el('p','No matching applicants.','sl-muted'));c.append(directory);
  const pages=el('div',null,'sl-filters');if(applicantPage>0)pages.append(quiet('Previous',()=>{applicantPage--;return openApplicants()}));if(rows.length===50)pages.append(quiet('Next',()=>{applicantPage++;return openApplicants()}));c.append(pages);openDialog('Find an applicant',c)
 };
 const openUsers=async()=>{
  if(membership.role!=='supreme')throw Error('Forbidden');
  const c=el('div',null,'sl-detail'),controls=el('div',null,'sl-filters');const [w,i]=field('Search name, email or class','search',directorySearch);const search=()=>{directorySearch=i.value;directoryPage=0;return openUsers()};i.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();search().catch(fail)}});add(controls,w,quiet('Search',search));c.append(controls);
  const users=await rpc('directory',{p_search:directorySearch,p_offset:directoryPage*50});const directory=el('div',null,'sl-directory');
  for(const u of users){const line=el('div',null,'sl-directory-row'),id=el('div');add(id,el('strong',u.display_name||u.email),el('p',u.email,'sl-muted break-all'));add(line,id,el('span',roleLabel(u)+(u.active&&u.class_name?' · '+u.class_name:''),'sl-muted'));if(u.role!=='supreme')line.append(quiet('Edit',()=>editMember(u)));directory.append(line)}if(!users.length)directory.append(el('p','No matching users.','sl-muted'));c.append(directory);
  const pages=el('div',null,'sl-filters');if(directoryPage>0)pages.append(quiet('Previous',()=>{directoryPage--;return openUsers()}));if(users.length===50)pages.append(quiet('Next',()=>{directoryPage++;return openUsers()}));c.append(pages);openDialog('Manage users',c)
 };
 const openPasscodes=()=>{
  if(membership.role!=='supreme')throw Error('Forbidden');
  const c=el('div',null,'sl-detail');c.append(el('p','Set or replace each division’s passcode. Existing members are unaffected.','sl-muted'));
  for(const d of ['middle','high']){const p=card(),[w,i]=field((d==='middle'?'Middle School · SL':'High School · CAS')+' passcode','password');i.autocomplete='new-password';const result=el('p','','sl-muted');add(p,w,action('Update passcode',async()=>{if(!confirm('Replace the '+d+' school registration passcode?'))return;await rpc('set_passcode',{p_division:d,p_passcode:i.value});i.value='';result.textContent='Passcode updated.'}),result);c.append(p)}openDialog('Registration passcodes',c)
 };
 const showDetails=(a)=>{
  const c=el('div',null,'sl-detail');add(c,pill(a.status),el('p',a.applicant_name+' · Class '+a.class_name+' · '+program(a.division)+' · '+a.activity_date,'sl-muted'),el('p','Project: '+projectName(a),'sl-muted'),el('p','Requested: '+a.requested_hours+' h'+(a.approved_hours!=null?' · Approved: '+a.approved_hours+' h':''),'font-semibold'),el('p',a.description,'whitespace-pre-wrap break-words'),el('p',a.reason?'Reason: '+a.reason:'','whitespace-pre-wrap break-words'));
  const proof=el('div',null,'sl-grid');add(c,quiet('View proof images ('+a.proof_paths.length+')',async()=>{proof.replaceChildren();for(const p of a.proof_paths)await showProof(p,proof)}),proof);
  const supreme=membership.role==='supreme',submit=supreme||['member','comanager'].includes(membership.role),review=supreme||membership.role==='manager';
  if(tab==='mine'&&submit&&a.user_id===user.id&&(a.status==='pending'||(a.status==='rejected'&&a.division===membership.division)))c.append(action(a.status==='pending'?'Edit application':'Resubmit application',()=>{closeDialog();editor=a;return render()}));
  if(tab==='review'&&review&&(supreme||a.user_id!==user.id)&&(a.status==='pending'||supreme)){
   const [dw,d]=select('Decision',[['','Choose a decision'],['approved','Approve'],['rejected','Not approved'],...(supreme&&a.status!=='pending'?[['pending','Reopen as pending']]:[])],'');
   const [hw,h]=field('Approved hours','number',a.approved_hours??a.requested_hours),[rw,r]=field('Reason (optional)','textarea',a.reason);h.step='0.01';h.min='0.01';hw.hidden=true;rw.hidden=true;d.onchange=()=>{hw.hidden=d.value!=='approved';rw.hidden=d.value!=='rejected'};
   const reviewForm=el('div',null,'sl-review-form');add(reviewForm,heading('Review decision'),dw,hw,rw,action('Save decision',()=>{if(!d.value)throw Error('Choose a decision.');if(d.value==='approved'&&(!(Number(h.value)>0)||Number(h.value)>1000))throw Error('Enter valid approved hours.');return decide(a,d.value,d.value==='approved'?Number(h.value):null,d.value==='rejected'?r.value:null)}));c.append(reviewForm)
  }
  openDialog(a.activity_name,c);
 };
 const editMember=(u)=>{
  const c=el('div',null,'sl-detail'),initial=!u.active?'user':['manager','comanager'].includes(u.role)?u.division+'_'+u.role:'member';
  const [rw,ri]=select('Role',[['user','User'],['member','Member'],['high_manager','High School Manager'],['middle_manager','Middle School Manager'],['high_comanager','High School Co-manager'],['middle_comanager','Middle School Co-manager']],initial);
  const [cw,ci]=field('Class (grade-number)','text',u.class_name);ci.placeholder='9-1';const hint=el('p','','sl-muted');
  const update=()=>{cw.hidden=ri.value==='user';hint.textContent=ri.value==='user'?'Regular website access only. Historical applications are preserved.':ri.value.startsWith('high_')?'Enter a grade 9–12 class. '+(ri.value.endsWith('_comanager')?'Submit own CAS applications, view division records and create projects.':'CAS review and project creation.'):ri.value.startsWith('middle_')?'Enter a grade 6–8 class. '+(ri.value.endsWith('_comanager')?'Submit own SL applications, view division records and create projects.':'SL review and project creation.'):'Class determines whether the member submits SL or CAS hours.'};ri.onchange=update;update();
  add(c,quiet('Back to users',openUsers),el('p',u.email,'sl-muted break-all'),rw,cw,hint,action('Save role',async()=>{
   const value=ri.value,cls=ci.value.trim();
   if(value==='user'){if(u.role&&u.active)await rpc('set_member',{p_user:u.user_id,p_role:u.role,p_class:u.class_name,p_active:false});}
   else{if(!/^(6|7|8|9|10|11|12)-[1-9][0-9]?$/.test(cls))throw Error('Enter a valid class, for example 9-1.');const grade=Number(cls.split('-')[0]);if(value.startsWith('high_')&&grade<9||value.startsWith('middle_')&&grade>8)throw Error('The selected manager role must match the school division.');await rpc('set_member',{p_user:u.user_id,p_role:value==='member'?'member':value.endsWith('_comanager')?'comanager':'manager',p_class:cls,p_active:true})}
   notice.textContent='Role updated.';await openUsers();if(dialogNotice){dialogNotice.textContent='Role updated.';dialogNotice.className='text-sm text-emerald-700'}
  }));openDialog(u.display_name||u.email,c)
 };
 const decide=async(a,s,h,r)=>{await rpc('review_application',{p_id:a.id,p_status:s,p_hours:h,p_reason:r,p_version:a.version});notice.textContent='Decision saved.';await render()};
 const fail=e=>{const target=dialogNotice||notice;if(!dialogNotice)root.hidden=false;target.textContent='SL / CAS workspace unavailable: '+(e.message||String(e));target.className='text-red-700 text-sm';if(!dialogNotice&&!root.contains(notice))root.append(notice)};
 try{await render()}catch(e){fail(e)}
};
