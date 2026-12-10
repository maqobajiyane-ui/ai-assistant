'use client';
import { useEffect, useState } from 'react';
export default function PrivacyContact(){
  const [email,setEmail]=useState(null);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/privacy',{signal:controller.signal}).then(r=>r.ok?r.json():null).then(data=>setEmail(data?.email||null)).catch(()=>{});
    return()=>controller.abort();
  },[]);
  return email?<p>To ask about, correct or delete your information, contact <a href={'mailto:'+email}>{email}</a>.</p>
    :<p>Contact the operator who gave you access to this private pilot to ask about, correct or delete your information.</p>;
}
