import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Scissors, CalendarDays, Clock3, UserRound, LogOut, Menu, X, ArrowRight, Check, ShieldCheck, Instagram, MapPin, Phone, Mail, ChevronRight, Sparkles, MessageCircle } from 'lucide-react';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = SUPABASE_URL && SUPABASE_ANON_KEY ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const initialServices = [
  ['Pezinho',15,10],['Corte & Sobrancelha',55,50],['Corte & Barba',70,60],
  ['Luzes',0,180],['Platinado',0,180],['Corte Express Plano',25,25],
  ['Barba Express Plano',25,25],['Corte & Barba Express Plano',50,50],
  ['Corte',40,40],['Barba',35,30],['Sobrancelha',15,10]
].map(([name,price,duration])=>({id:name,name,price_cents:price*100,duration_minutes:duration,active:true}));

const money = cents => (cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const today = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };

function App(){
  const [session,setSession]=useState(null);
  const [profile,setProfile]=useState(null);
  const [barberProfile,setBarberProfile]=useState(null);
  const [services,setServices]=useState(initialServices);
  const [barbers,setBarbers]=useState([]);
  const [appointments,setAppointments]=useState([]);
  const [page,setPage]=useState('account');
  const [menu,setMenu]=useState(false);
  const [authMode,setAuthMode]=useState('login');
  const [auth,setAuth]=useState({name:'',phone:'',email:'',password:''});
  const [notificationsConsent,setNotificationsConsent]=useState(false);
  const [selected,setSelected]=useState([]);
  const [barber,setBarber]=useState('');
  const [date,setDate]=useState(today());
  const [time,setTime]=useState('');
  const [slots,setSlots]=useState([]);
  const [loading,setLoading]=useState(false);
  const [notice,setNotice]=useState('');
  const [adminTab,setAdminTab]=useState('agenda');

  useEffect(()=>{
    if(!supabase)return;
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    if(!supabase)return;
    loadPublic();
  },[]);
  useEffect(()=>{
    if(session?.user?.id){window.OneSignalDeferred=window.OneSignalDeferred||[];window.OneSignalDeferred.push(async function(OneSignal){try{await OneSignal.login(session.user.id);}catch(error){console.error('OneSignal login:',error);}});}
    if(!supabase || !session?.user){setProfile(null);setBarberProfile(null);setAppointments([]);return;}
    (async()=>{
      const [{data:p},{data:assigned}]=await Promise.all([
        supabase.from('profiles').select('*').eq('id',session.user.id).maybeSingle(),
        supabase.from('barbers').select('id,display_name').eq('user_id',session.user.id).maybeSingle()
      ]);
      setProfile(p);
      setBarberProfile(assigned||null);
      let query=supabase.from('appointments').select('*, profiles(full_name), barbers(display_name), appointment_services(*, services(name))').neq('status','cancelled').order('starts_at',{ascending:true});
      if(p?.role!=='admin' && assigned?.id) query=query.eq('barber_id',assigned.id);
      const {data:a,error}=await query;
      if(error){setNotice(error.message);setAppointments([]);return;}
      setAppointments(a||[]);
    })();
  },[session,page]);
  useEffect(()=>{
    if(!supabase || !barber || !date || !selected.length){setSlots([]);setTime('');return;}
    loadSlots();
  },[barber,date,selected]);
  async function loadPublic(){
    const [{data:s},{data:b}]=await Promise.all([
      supabase.from('services').select('*').eq('active',true).order('sort_order'),
      supabase.from('barbers').select('id,display_name').eq('active',true).order('display_name')
    ]);
    if(s?.length)setServices(s);
    if(b)setBarbers(b);
  }
  async function loadSlots(){
    setSlots([]);setTime('');
    const duration=selected.reduce((n,id)=>n+(services.find(s=>s.id===id)?.duration_minutes||0),0);
    const {data,error}=await supabase.rpc('available_slots',{p_barber_id:barber,p_day:date,p_duration_minutes:duration});
    if(error){setNotice(error.message);return;}
    setSlots(data||[]);
  }
  const chosen=useMemo(()=>services.filter(s=>selected.includes(s.id)),[services,selected]);
  const total=chosen.reduce((n,s)=>n+s.price_cents,0);
  const duration=chosen.reduce((n,s)=>n+s.duration_minutes,0);
  const visiblePage=session? page : 'account';
  const isAdmin=profile?.role==='admin';
  const isBarber=!!barberProfile?.id;
  function toggleService(id){setSelected(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);}
  function handleNotificationConsent(checked){
    setNotificationsConsent(checked);
    if(!checked)return;
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function(OneSignal){
      try{
        const granted=await OneSignal.Notifications.requestPermission();
        if(granted) await OneSignal.User.PushSubscription.optIn();
        else setNotice('Permissão de notificações não concedida. Você pode alterar isso nas configurações do navegador.');
      }catch(error){setNotice('Não foi possível solicitar notificações agora. Permita-as nas configurações do navegador.');}
    });
  }
  async function submitAuth(e){
    e.preventDefault();if(authMode==='signup'&&!notificationsConsent){setNotice('Marque a opção de notificações para criar sua conta.');return;}if(!supabase){setNotice('Configure o Supabase para ativar cadastro e login.');return;}
    setLoading(true);setNotice('');
    try{
      if(authMode==='signup'){
        const {data,error}=await supabase.auth.signUp({email:auth.email,password:auth.password,options:{data:{full_name:auth.name,phone:auth.phone}}});
        if(error)throw error;
        if(data.session){setSession(data.session);window.OneSignalDeferred=window.OneSignalDeferred||[];window.OneSignalDeferred.push(async function(OneSignal){try{await OneSignal.login(data.session.user.id);}catch(error){console.error('OneSignal login:',error);}});setPage('home');setNotice('Conta criada com sucesso! Você já está conectado.');}
        else setNotice('Conta criada. Se o Supabase solicitar confirmação, desative a confirmação de e-mail nas configurações de autenticação para permitir acesso imediato.');
      }else{
        const {error}=await supabase.auth.signInWithPassword({email:auth.email,password:auth.password});
        if(error)throw error;setPage('home');
      }
    }catch(err){setNotice(err.message||'Não foi possível concluir.');}
    finally{setLoading(false);}
  }
  async function book(){
    if(!session){setNotice('Entre na sua conta antes de agendar.');setPage('account');return;}
    if(!barber||!time||!chosen.length){setNotice('Escolha os serviços, barbeiro, data e horário.');return;}
    const whatsappWindow=window.open('about:blank','_blank');
    setLoading(true);setNotice('');
    const start=new Date(date+'T'+time+':00-03:00');
    const end=new Date(start.getTime()+duration*60000);
    const {data:appointmentId,error}=await supabase.rpc('create_booking',{p_barber_id:barber,p_starts_at:start.toISOString(),p_ends_at:end.toISOString(),p_service_ids:selected});
    setLoading(false);
    if(error){if(whatsappWindow)whatsappWindow.close();setNotice(error.message);return;}
    let notificationMessage='Agendamento confirmado! O pagamento será feito presencialmente após o atendimento.';
    const selectedBarber=barbers.find(b=>b.id===barber);
    const barberName=selectedBarber?.display_name||'Barbeiro';
    const barberPhone=barberName.toLowerCase().includes('renan')?'555491030643':barberName.toLowerCase().includes('talisson')?'555499211160':null;
    if(barberPhone&&whatsappWindow){
      const clientName=profile?.full_name||session.user.user_metadata?.full_name||session.user.email||'Cliente';
      const serviceNames=chosen.map(s=>s.name).join(', ');
      const dateLabel=start.toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'long'});
      const message=`NOVO AGENDAMENTO — BARBEARIA DE ANDRADE\n\nCliente: ${clientName}\nServiço(s): ${serviceNames}\nData: ${dateLabel}\nHorário: ${time}\nBarbeiro: ${barberName}`;
      whatsappWindow.location.href=`https://wa.me/${barberPhone}?text=${encodeURIComponent(message)}`;
    }else if(whatsappWindow){whatsappWindow.close();}
    const {error:pushError}=await supabase.functions.invoke('send-booking-notification',{body:{appointment_id:appointmentId}});
    if(pushError){console.error('Falha ao enviar confirmação push:',pushError);notificationMessage+=' A confirmação foi salva, mas não foi possível enviar a notificação push agora.';}
    if(!barberPhone)notificationMessage+=' Não foi possível identificar o WhatsApp do barbeiro.';
    else notificationMessage+=' O WhatsApp do barbeiro foi aberto com a mensagem pronta; confirme o envio no WhatsApp.';
    setNotice(notificationMessage);
    setSelected([]);setTime('');setPage('account');
  }
  async function cancelBooking(id){
    const {error}=await supabase.rpc('cancel_booking',{p_appointment_id:id});
    if(error){setNotice(error.message);return;}
    setAppointments(current=>current.filter(a=>a.id!==id));
    const {data:pushData,error:pushError}=await supabase.functions.invoke('send-cancellation-notification',{body:{appointment_id:id}});
    setNotice(pushError||!pushData?.sent?'Horário cancelado e removido da agenda, mas não foi possível confirmar o aviso ao barbeiro.':'Horário cancelado. Ele foi removido das agendas e o barbeiro foi avisado.');
    const {data}=await supabase.from('appointments').select('*, barbers(display_name), appointment_services(*, services(name))').neq('status','cancelled').order('starts_at');
    setAppointments(data||[]);
  }
  async function enableNotifications(){
    if(!session?.user){setNotice('Entre na sua conta para ativar as notificações.');return;}
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function(OneSignal){
      try{
        await OneSignal.login(session.user.id);
        const granted=await OneSignal.Notifications.requestPermission();
        if(granted){
          await OneSignal.User.PushSubscription.optIn();
          setNotice('Notificações ativadas neste dispositivo.');
        }else setNotice('A permissão de notificações não foi concedida. Verifique as configurações do navegador.');
      }catch(error){setNotice('Não foi possível ativar as notificações: '+(error?.message||'tente novamente.'));}
    });
  }
  async function signOut(){await supabase?.auth.signOut();setProfile(null);setPage('home');}
  const startBooking=()=>{setMenu(false);setPage('booking');window.scrollTo({top:0,behavior:'smooth'});};
  return <div className="app">
    <header className="header"><a className="brand" href="#" onClick={e=>{e.preventDefault();setPage(session?'home':'account')}}><span className="brand-mark"><Scissors size={22}/></span><span>DE ANDRADE<small>BARBEARIA</small></span></a>
      <button className="menu-toggle" onClick={()=>setMenu(!menu)} aria-label="Abrir menu">{menu?<X/>:<Menu/>}</button>
      <nav className={menu?'nav open':'nav'}>{session?<><button onClick={()=>{setPage('home');setMenu(false)}}>Início</button><button onClick={()=>{setPage('services');setMenu(false)}}>Serviços</button><button onClick={startBooking}>Agendar</button><a className="nav-login" href="https://www.instagram.com/studio_deandrade/" target="_blank" rel="noreferrer"><Instagram size={15}/> Instagram</a><a style={{display:"inline-flex",alignItems:"center",gap:7,color:"inherit",textDecoration:"none"}} href="https://wa.me/555499211160" target="_blank" rel="noreferrer" aria-label="WhatsApp Talisson"><span style={{width:22,height:22,borderRadius:"50%",background:"#25D366",color:"#fff",display:"inline-flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><MessageCircle size={14}/></span> Talisson</a><a style={{display:"inline-flex",alignItems:"center",gap:7,color:"inherit",textDecoration:"none"}} href="https://wa.me/555491030643" target="_blank" rel="noreferrer" aria-label="WhatsApp Renan"><span style={{width:22,height:22,borderRadius:"50%",background:"#25D366",color:"#fff",display:"inline-flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><MessageCircle size={14}/></span> Renan</a>{session?<><button onClick={()=>{setPage('account');setMenu(false)}}>Minha conta</button>{(isAdmin||isBarber)&&<button onClick={()=>{setPage('admin');setMenu(false)}}>Painel</button>}<button className="nav-login" onClick={signOut}><LogOut size={15}/> Sair</button></>:<button className="nav-login" onClick={()=>setPage('account')}>Entrar <ArrowRight size={15}/></button>}</>:<button className="nav-login" onClick={()=>setPage('account')}>Entrar / Criar conta <ArrowRight size={15}/></button>}</nav>
    </header>
    {notice&&<div className="notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Fechar">×</button></div>}
    {visiblePage==='home'&&<><main><section className="hero"><div className="hero-copy"><span className="eyebrow"><span/> EXPERIÊNCIA DE BARBEARIA</span><h1>Seu estilo.<br/><em>Sua identidade.</em></h1><p>Mais do que um corte, uma experiência feita para você. Escolha seu serviço e reserve seu horário em poucos cliques.</p><div className="hero-actions"><button className="btn primary" onClick={startBooking}>Agendar horário <ArrowRight size={17}/></button><button className="btn ghost" onClick={()=>setPage('services')}>Conhecer serviços</button></div><div className="hero-proof"><div className="proof-icon"><Scissors size={18}/></div><span>Precisão em cada detalhe<small>Atendimento com hora marcada</small></span></div></div><div className="hero-photo"><div className="photo-overlay"/><div className="photo-caption"><span>DE ANDRADE</span><small>TRADIÇÃO • ESTILO • PERSONALIDADE</small></div></div><div className="hero-index">01 <span/> 03</div></section>
      <section className="intro section"><div><span className="eyebrow">A BARBEARIA</span><h2>O cuidado que<br/>seu estilo merece.</h2></div><p>Um ambiente pensado para quem valoriza qualidade, atenção aos detalhes e um atendimento sem pressa. Aqui, seu horário é respeitado.</p></section>
      <section className="section services-preview"><div className="section-head"><div><span className="eyebrow">ESCOLHA SEU SERVIÇO</span><h2>Serviços em destaque</h2></div><button className="text-link" onClick={()=>setPage('services')}>Ver todos <ArrowRight size={16}/></button></div><ServiceGrid services={services.slice(0,4)} selected={selected} toggle={toggleService}/></section>
      <section className="booking-banner"><div><span className="eyebrow">SEU PRÓXIMO VISUAL COMEÇA AQUI</span><h2>Reserve seu momento.</h2><p>Escolha o serviço, encontre o melhor horário e deixe o resto com a gente.</p></div><button className="btn primary" onClick={startBooking}>Agendar agora <ArrowRight size={17}/></button></section></main><Footer/></>}
    {visiblePage==='services'&&<main className="inner-page"><div className="page-title"><span className="eyebrow">QUALIDADE EM CADA DETALHE</span><h1>Nossos <em>serviços.</em></h1><p>Escolha o cuidado ideal para o seu estilo.</p></div><ServiceGrid services={services} selected={selected} toggle={toggleService}/><div className="center-action"><button className="btn primary" onClick={startBooking}>Continuar para agendamento <ArrowRight size={17}/></button></div></main>}
    {visiblePage==='booking'&&<main className="inner-page narrow"><div className="page-title"><span className="eyebrow">RESERVA ONLINE</span><h1>Agende seu <em>horário.</em></h1><p>Selecione os serviços, o profissional, a data e o horário. O pagamento é feito presencialmente após o corte.</p></div><div className="booking-layout"><div className="booking-main"><div className="step"><b>01</b><div><h3>Escolha os serviços</h3><p>Você pode selecionar mais de um.</p></div></div><ServiceGrid services={services} selected={selected} toggle={toggleService}/><div className="step"><b>02</b><div><h3>Escolha o profissional</h3><p>Selecione quem fará seu atendimento.</p></div></div>{barbers.length?<select value={barber} onChange={e=>setBarber(e.target.value)}><option value="">Selecione o barbeiro</option>{barbers.map(b=><option key={b.id} value={b.id}>{b.display_name}</option>)}</select>:<p className="hint">Os profissionais aparecerão aqui quando forem cadastrados no painel do Supabase.</p>}<div className="step"><b>03</b><div><h3>Data e horário</h3><p>Somente horários disponíveis serão exibidos.</p></div></div><input type="date" min={today()} value={date} onChange={e=>setDate(e.target.value)}/><div className="slots">{slots.length?slots.map(s=><button key={s.slot} className={time===s.slot?'slot active':'slot'} onClick={()=>setTime(s.slot)}>{s.slot}</button>):<p className="hint">Para mostrar os horários, selecione um serviço e um profissional. Se nenhum horário aparecer, cadastre os dias e horários de funcionamento no Supabase.</p>}</div></div><aside className="summary"><h3>Resumo do agendamento</h3>{chosen.length?chosen.map(s=><div className="summary-line" key={s.id}><span>{s.name}<small>{s.duration_minutes} min</small></span><b>{money(s.price_cents)}</b></div>):<p className="hint">Nenhum serviço selecionado.</p>}<div className="summary-total"><span>Valor a pagar presencialmente</span><b>{money(total)}</b></div><p className="summary-time"><Clock3 size={15}/> Duração estimada: {duration} min</p><button className="btn primary full" disabled={!chosen.length||loading} onClick={book}>{loading?'Salvando...':'Confirmar reserva'} <ArrowRight size={16}/></button><small className="secure"><ShieldCheck size={14}/> Nenhuma cobrança online. Pagamento somente presencial, após o atendimento.</small></aside></div></main>}
    {visiblePage==='account'&&<main className="inner-page narrow"><div className="page-title"><span className="eyebrow">ÁREA DO CLIENTE</span><h1>Minha <em>conta.</em></h1><p>Acesse seus dados e acompanhe seus horários.</p></div>{!session?<form className="auth-card" onSubmit={submitAuth}><div className="auth-tabs"><button type="button" className={authMode==='login'?'selected':''} onClick={()=>setAuthMode('login')}>Entrar</button><button type="button" className={authMode==='signup'?'selected':''} onClick={()=>setAuthMode('signup')}>Criar conta</button></div>{authMode==='signup'&&<><label>Nome completo<input required value={auth.name} onChange={e=>setAuth({...auth,name:e.target.value})} placeholder="Seu nome"/></label><label>Telefone<input required value={auth.phone} onChange={e=>setAuth({...auth,phone:e.target.value})} placeholder="(00) 00000-0000"/></label><label className="notification-consent"><input type="checkbox" required checked={notificationsConsent} onChange={e=>handleNotificationConsent(e.target.checked)}/><span>Aceito receber notificações sobre meus agendamentos e lembretes da barbearia. <strong>Obrigatório para criar a conta.</strong></span></label></>}<label>E-mail<input required type="email" value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})} placeholder="voce@email.com"/></label><label>Senha<input required type="password" minLength="6" value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})} placeholder="Sua senha"/></label><button className="btn primary full" disabled={loading}>{loading?'Aguarde...':authMode==='login'?'Entrar na minha conta':'Criar minha conta'} <ArrowRight size={16}/></button><p className="hint">Autenticação segura via Supabase. A recuperação de senha pode ser ativada após configurar o provedor de e-mail.</p></form>:<div className="account-panel"><div className="account-welcome"><UserRound/><div><h3>Olá, {profile?.full_name||session.user.email}</h3><p>{session.user.email}</p></div></div><button className="btn ghost" onClick={enableNotifications}>Ativar notificações neste dispositivo</button><h3>Meus agendamentos</h3>{appointments.filter(a=>a.client_id===session.user.id).length?appointments.filter(a=>a.client_id===session.user.id).map(a=><div className="appointment" key={a.id}><div><b>{new Date(a.starts_at).toLocaleString('pt-BR',{dateStyle:'medium',timeStyle:'short'})}</b><small>Barbeiro: {a.barbers?.display_name||'Não informado'} • {a.status}</small><small>Serviço(s): {a.appointment_services?.map(x=>x.services?.name).filter(Boolean).join(', ')||'Não informado'}</small></div><button onClick={()=>cancelBooking(a.id)}>Cancelar</button></div>):<p className="hint">Você ainda não possui agendamentos.</p>}<button className="btn ghost" onClick={startBooking}>Fazer novo agendamento</button></div>}</main>}
    {visiblePage==='admin'&&<main className="inner-page"><div className="page-title"><span className="eyebrow">{isAdmin?'GESTÃO DA BARBEARIA':'ÁREA DO PROFISSIONAL'}</span><h1>{isAdmin?'Painel':'Minha agenda'} <em>{isAdmin?'administrativo.':'de atendimentos.'}</em></h1><p>{isAdmin?'Visualização geral dos agendamentos.':`Agenda exclusiva de ${barberProfile?.display_name||'seu perfil'}.`}</p></div>{!isAdmin&&!isBarber?<p className="hint">Acesso restrito. Esta conta não está vinculada a um barbeiro nem possui permissão administrativa.</p>:<div className="admin-panel"><button className="btn ghost" onClick={enableNotifications}>Ativar notificações neste dispositivo</button>{isAdmin&&<div className="admin-tabs"><button onClick={()=>setAdminTab('agenda')}>Agendamentos</button><button onClick={()=>setAdminTab('servicos')}>Serviços</button></div>}{(!isAdmin||adminTab==='agenda')?(appointments.length?appointments.map(a=><div className="appointment" key={a.id}><div><b>{new Date(a.starts_at).toLocaleString('pt-BR')}</b><small>Cliente: {a.profiles?.full_name||'Cliente'}</small><small>Serviço(s): {a.appointment_services?.map(x=>x.services?.name).filter(Boolean).join(', ')||'Não informado'}</small><small>Status: {a.status}</small></div>{isAdmin&&<button onClick={()=>cancelBooking(a.id)}>Cancelar</button>}</div>):<p className="hint">Ainda não há agendamentos nesta agenda.</p>):<p className="hint">Os serviços são gerenciados diretamente na tabela services do Supabase nesta primeira versão.</p>}</div>}</main>}
  </div>;
}
function ServiceGrid({services,selected,toggle}){return <div className="service-grid">{services.map((s,i)=><button key={s.id} className={selected.includes(s.id)?'service-card chosen':'service-card'} onClick={()=>toggle(s.id)}><div className={'service-image image-'+(i%5)}><span>{String(i+1).padStart(2,'0')}</span>{selected.includes(s.id)&&<i><Check size={18}/></i>}</div><div className="service-info"><h3>{s.name}</h3><div><b>{money(s.price_cents)}</b><small><Clock3 size={13}/> {s.duration_minutes} min</small></div></div></button>)}</div>}
function Footer(){return <footer className="footer"><div className="brand"><span className="brand-mark"><Scissors size={20}/></span><span>DE ANDRADE<small>BARBEARIA</small></span></div><p>Estilo, cuidado e personalidade.</p><div className="footer-contact"><a className="maps-link" href="https://www.google.com/maps/search/?api=1&query=Waldemar%20Jacob%20Michel%2C%2035%2C%20Passo%20Fundo%2C%20RS%2C%2099060-469" target="_blank" rel="noreferrer"><img src="https://www.google.com/images/branding/product/1x/maps_64dp.png" alt="" width="20" height="20"/> Ver endereço no Google Maps</a><a href="https://www.instagram.com/studio_deandrade/" target="_blank" rel="noreferrer"><Instagram size={15}/> @studio_deandrade</a></div><small>© {new Date().getFullYear()} Barbearia De Andrade. Todos os direitos reservados.</small></footer>}
export default App;