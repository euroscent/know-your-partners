import { useCallback, useEffect, useState } from "react";
import { applicantDb, ApplicantWorkflow, loadApplicantWorkflows } from "@/lib/applicantWorkflow";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/lib/toast-stub";
import { Check, X, Eye, RefreshCw, UserCheck, FileCheck2, AlertCircle } from "lucide-react";

// Self-registrierte Mitarbeiter (ohne Bewerbung) laden ihre Ausweisdokumente
// über die Verifikations-Seite direkt in die Tabelle "verification_uploads".
// Diese Einreichungen tauchten bisher nur unter "Mitarbeiter" auf. Damit sie
// zentral hier geprüft werden können, werden sie zusätzlich geladen und direkt
// genehmigt/abgelehnt (setzt profiles.verified, analog zum "Mitarbeiter"-Tab).
type KycEntry = {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  verified: boolean | null;
  documents: {
    document_type: string;
    file_path: string | null;
    mime_type: string | null;
    base64_content: string | null;
    uploaded_at: string | null;
  }[];
};

function kycImage(doc: KycEntry["documents"][number]): string {
  if (doc.base64_content) {
    return String(doc.base64_content).startsWith("data:")
      ? String(doc.base64_content)
      : `data:${doc.mime_type || "image/jpeg"};base64,${doc.base64_content}`;
  }
  return doc.file_path || "";
}

export default function ApplicantVerifications() {
  const { lang } = useI18n();const tr=(de:string,en:string)=>lang==='en'?en:de;
  const [rows,setRows]=useState<ApplicantWorkflow[]>([]);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  const [selected,setSelected]=useState<ApplicantWorkflow|null>(null);const [images,setImages]=useState<string[]>([]);const [reason,setReason]=useState('');const [busy,setBusy]=useState(false);
  const [kyc,setKyc]=useState<KycEntry[]>([]);const [kycLoading,setKycLoading]=useState(true);const [kycError,setKycError]=useState('');
  const [kycSelected,setKycSelected]=useState<KycEntry|null>(null);const [kycImages,setKycImages]=useState<string[]>([]);const [kycBusy,setKycBusy]=useState(false);
  const refresh=async()=>{try{setRows(await loadApplicantWorkflows());setError('');}catch{setError(tr('Aufnahmestatus nicht verfügbar. Einrichtung erforderlich.','Onboarding status unavailable. Setup required.'));}finally{setLoading(false);}};
  const refreshKyc=useCallback(async()=>{
    try{
      const {data:uploads,error:uErr}=await supabase.from('verification_uploads').select('user_id,document_type,file_path,mime_type,base64_content,uploaded_at');
      if(uErr) throw uErr;
      const byUser=new Map<string,Set<string>>();
      for(const u of uploads||[]){if(!u?.user_id)continue;const set=byUser.get(u.user_id)||new Set<string>();set.add(u.document_type);byUser.set(u.user_id,set);}
      if(byUser.size===0){setKyc([]);setKycError('');return;}
      const ids=[...byUser.keys()];
      const {data:profiles,error:pErr}=await supabase.from('profiles').select('id,first_name,last_name,email,verified').in('id',ids);
      if(pErr) throw pErr;
      const entries:KycEntry[]=(profiles||[]).map((p:any)=>({
        user_id:p.id,first_name:p.first_name,last_name:p.last_name,email:p.email,verified:p.verified,
        documents:(uploads||[]).filter(u=>u.user_id===p.id).sort((a,b)=>(a.document_type||'').localeCompare(b.document_type||'')),
      }));
      setKyc(entries);setKycError('');
    }catch(e:any){setKycError(e?.message||tr('Verifikations-Dokumente konnten nicht geladen werden.','Could not load verification documents.'));}
    finally{setKycLoading(false);}
  },[lang]);
  useEffect(()=>{refresh();refreshKyc();const t=window.setInterval(()=>{refresh();refreshKyc();},15000);return()=>window.clearInterval(t);},[refresh,refreshKyc]);
  const open=async(row:ApplicantWorkflow)=>{setSelected(row);setImages([]);setReason('');setBusy(true);try{
    const urls=[];for(const path of [row.id_front_path,row.id_back_path]){if(!path)continue;const {data,error}=await applicantDb.storage.from('verification-documents').createSignedUrl(path,120);if(error)throw error;urls.push(data.signedUrl);}setImages(urls);
  }catch{setError(tr('Ausweisbilder konnten nicht geladen werden.','Could not load identity images.'));}finally{setBusy(false);}};
  const review=async(approve:boolean)=>{if(!selected)return;setBusy(true);try{const {error}=await applicantDb.rpc('review_applicant_identity',{_user:selected.user_id,_approve:approve,_reason:approve?null:reason});if(error)throw error;setSelected(null);setImages([]);await refresh();}catch(e:any){setError(e.message);}finally{setBusy(false);}};
  const openKyc=async(entry:KycEntry)=>{setKycSelected(entry);setKycBusy(true);try{
    const urls:string[]=[];
    for(const doc of entry.documents){if(doc.file_path){const {data,error}=await supabase.storage.from('kyc-uploads').createSignedUrl(doc.file_path,120);if(error||!data){const fb=await supabase.storage.from('verification-documents').createSignedUrl(doc.file_path,120);urls.push(fb.data?.signedUrl||'');}else{urls.push(data.signedUrl);}}else{const img=kycImage(doc);if(img)urls.push(img);}}
    setKycImages(urls);
  }catch{setKycError(tr('Ausweisbilder konnten nicht geladen werden.','Could not load identity images.'));}finally{setKycBusy(false);}};
  const reviewKyc=async(approve:boolean)=>{if(!kycSelected)return;setKycBusy(true);try{
    const {error}=await supabase.from('profiles').update({verified:approve}).eq('id',kycSelected.user_id);
    if(error) throw error;
    if(approve) toast(tr('Verifiziert – Status aktualisiert.','Verified – status updated.'));
    else toast.error(tr('Abgelehnt – Status aktualisiert.','Rejected – status updated.'));
    setKycSelected(null);setKycImages([]);await refreshKyc();
  }catch(e:any){setKycError(e?.message||tr('Status konnte nicht aktualisiert werden.','Status could not be updated.'));}finally{setKycBusy(false);}};
  return <div className="p-4 md:p-8 space-y-6">
    <div className="flex justify-between items-center"><h1 className="text-3xl font-semibold">{tr('Verifizierungen','Verifications')}</h1><Button variant="ghost" size="icon" title={tr('Aktualisieren','Refresh')} aria-label={tr('Aktualisieren','Refresh')} onClick={refresh}><RefreshCw className="h-4 w-4"/></Button></div>
    {error&&<p role="alert" className="text-destructive">{error}</p>}
    {loading?<p>{tr('Wird geladen…','Loading…')}</p>:rows.length===0?<p className="text-muted-foreground">{tr('Noch keine angenommenen Bewerber','No accepted applicants yet')}</p>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border">{[tr('Mitarbeiter','Employee'),tr('Vertrag','Contract'),tr('Bankdaten','Bank details'),tr('Identität','Identity'),tr('Status','Status'),''].map((title,i)=><th key={i} className="text-left py-3 pr-4">{title}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.user_id} className="border-b border-border"><td className="py-4 pr-4">{row.first_name} {row.last_name}<div className="text-muted-foreground break-all">{row.email}</div></td><td>{row.signed_at?tr('Unterschrieben','Signed'):tr('Ausstehend','Pending')}</td><td>{row.bank_complete?tr('Vollständig','Complete'):tr('Ausstehend','Pending')}</td><td>{({not_submitted:tr('Nicht eingereicht','Not submitted'),pending:tr('In Prüfung','Under review'),approved:tr('Genehmigt','Approved'),rejected:tr('Abgelehnt','Rejected')})[row.identity_status]}</td><td className={row.active?'text-primary':'text-muted-foreground'}>{row.active?tr('Aktiv','Active'):tr('In Aufnahme','Onboarding')}</td><td><Button variant="outline" size="sm" onClick={()=>open(row)}><Eye className="h-4 w-4 mr-2"/>{tr('Prüfen','Review')}</Button></td></tr>)}</tbody></table></div>}

    <div className="pt-6 border-t border-border space-y-4">
      <div className="flex items-center gap-2">
        <UserCheck className="h-5 w-5 text-primary" />
        <h2 className="text-xl font-semibold">{tr('Self-Registrierungen (Ausweis-Dokumente)','Self-registrations (ID documents)')}</h2>
      </div>
      <p className="text-sm text-muted-foreground">{tr('Mitarbeiter, die sich selbst registriert haben und über die Verifikations-Seite ihre Ausweisdokumente hochgeladen haben. Prüfen und genehmigen/ablehnen.','Employees who registered themselves and uploaded their ID documents via the verification page. Review and approve/reject.')}</p>
      {kycError&&<p role="alert" className="text-destructive">{kycError}</p>}
      {kycLoading?<p>{tr('Wird geladen…','Loading…')}</p>:kyc.length===0?<p className="text-muted-foreground">{tr('Keine self-registrierten Einreichungen vorhanden.','No self-registered submissions available.')}</p>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border">{[tr('Mitarbeiter','Employee'),tr('Dokumente','Documents'),tr('Status','Status'),''].map((title,i)=><th key={i} className="text-left py-3 pr-4">{title}</th>)}</tr></thead><tbody>{kyc.map(entry=><tr key={entry.user_id} className="border-b border-border"><td className="py-4 pr-4">{entry.first_name} {entry.last_name}<div className="text-muted-foreground break-all">{entry.email}</div></td><td><span className="inline-flex items-center gap-1 text-muted-foreground"><FileCheck2 className="h-4 w-4"/>{entry.documents.length} {tr('Dok.','docs')}</span></td><td className={entry.verified?'text-primary':'text-muted-foreground'}>{entry.verified?tr('Verifiziert','Verified'):tr('Ausstehend','Pending')}</td><td><Button variant="outline" size="sm" onClick={()=>openKyc(entry)}><Eye className="h-4 w-4 mr-2"/>{tr('Prüfen','Review')}</Button></td></tr>)}</tbody></table></div>}
    </div>

    <Dialog open={Boolean(selected)} onOpenChange={open=>{if(!open){setSelected(null);setImages([]);}}}><DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{selected?.first_name} {selected?.last_name}</DialogTitle></DialogHeader>
      {error&&<p role="alert" className="text-destructive">{error}</p>}
      {selected&&<><details><summary className="cursor-pointer font-medium">{tr('Vertrag ansehen','View contract')}</summary><div className="whitespace-pre-wrap text-sm border-y border-border py-4 max-h-64 overflow-auto">{new DOMParser().parseFromString(selected.contract_content||'','text/html').body.textContent}</div>{selected.signature_data&&<img src={selected.signature_data} className="h-24 max-w-full object-contain" alt={tr('Mitarbeiterunterschrift','Employee signature')}/>}<p className="text-sm">{selected.signed_at?new Date(selected.signed_at).toLocaleString(lang==='en'?'en-GB':'de-DE'):tr('Noch nicht unterschrieben','Not signed yet')}</p></details>
      {selected.company_signature && <div><p className="text-sm">EuroScent GmbH · Rolf Erwin Ruhfus</p><img src={selected.company_signature} alt={tr('Unterschrift Arbeitgeber','Employer signature')} className="h-24 max-w-full object-contain" /></div>}
      <div className="grid sm:grid-cols-2 gap-4">{images.map((url,i)=><figure key={url}><figcaption className="mb-2 text-sm">{i===0?tr('Vorderseite','Front'):tr('Rückseite','Back')}</figcaption><img src={url} alt={i===0?tr('Ausweis Vorderseite','ID front'):tr('Ausweis Rückseite','ID back')} className="w-full h-60 object-contain bg-muted"/></figure>)}</div>
      {selected.rejection_reason&&<p className="text-destructive">{selected.rejection_reason}</p>}
      {selected.identity_status==='pending'&&<><Textarea aria-label={tr('Ablehnungsgrund','Rejection reason')} placeholder={tr('Ablehnungsgrund','Rejection reason')} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/><div className="flex gap-2 flex-wrap"><Button disabled={busy||images.length!==2} onClick={()=>review(true)}><Check className="h-4 w-4 mr-2"/>{tr('Genehmigen','Approve')}</Button><Button variant="destructive" disabled={busy||reason.trim().length<3} onClick={()=>review(false)}><X className="h-4 w-4 mr-2"/>{tr('Ablehnen','Reject')}</Button></div></>}
      </>}
    </DialogContent></Dialog>

    <Dialog open={Boolean(kycSelected)} onOpenChange={open=>{if(!open){setKycSelected(null);setKycImages([]);}}}><DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{kycSelected?.first_name} {kycSelected?.last_name}<div className="text-sm text-muted-foreground font-normal">{kycSelected?.email}</div></DialogTitle></DialogHeader>
      {kycError&&<p role="alert" className="text-destructive">{kycError}</p>}
      {kycSelected&&<>
        <p className="text-sm text-muted-foreground flex items-center gap-2">{kycSelected.verified?<><Check className="h-4 w-4 text-primary"/>{tr('Aktuell verifiziert','Currently verified')}</> : <><AlertCircle className="h-4 w-4 text-amber-500"/>{tr('Ausstehend – bitte prüfen','Pending – please review')}</>}</p>
        <div className="grid sm:grid-cols-2 gap-4">{kycImages.map((url,i)=><figure key={i}><figcaption className="mb-2 text-sm">{(kycSelected.documents[i]?.document_type)||`Dokument ${i+1}`}</figcaption><img src={url} alt={kycSelected.documents[i]?.document_type||'document'} className="w-full h-60 object-contain bg-muted"/></figure>)}</div>
        <div className="flex gap-2 flex-wrap">
          <Button disabled={kycBusy||kycImages.length===0} onClick={()=>reviewKyc(true)}><Check className="h-4 w-4 mr-2"/>{tr('Genehmigen','Approve')}</Button>
          <Button variant="destructive" disabled={kycBusy} onClick={()=>reviewKyc(false)}><X className="h-4 w-4 mr-2"/>{tr('Ablehnen','Reject')}</Button>
        </div>
      </>}
    </DialogContent></Dialog>
  </div>;
}