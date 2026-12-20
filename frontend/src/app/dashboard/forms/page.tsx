'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { formsAPI } from '@/services/api';
import { Plus, ClipboardList, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';

export default function FormsPage() {
  const { isAdmin, user } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const {data, isLoading, isError, refetch} = useQuery({
    queryKey: ['forms', 'list', user?.id, page],
    queryFn: async () => (await formsAPI.list({page, size: 12})).data
  });
  const change = useMutation({
    mutationFn: ({id, status}: {id:number, status?:string}) =>
      status ? formsAPI.update(id, {status}) : formsAPI.delete(id),
    onSuccess: (_, action) => {
      if (!action.status && data.items.length === 1 && page > 1) setPage(page-1);
      client.invalidateQueries({queryKey:['forms']});
      toast.success(action.status ? 'Form updated' : 'Form deleted');
    },
    onError: () => toast.error('Could not update this form. Try again.')
  });
  return (
    <section className="form-space">
      <div className="form-mast">
        <div><p>{isAdmin ? 'Student engagement' : 'Student workspace'}</p>
          <h1>Forms</h1>
          <span>{isAdmin ? 'Create surveys and review responses.' : 'Open a form or check what you’ve submitted.'}</span>
        </div>
        {isAdmin && <Link href="/dashboard/forms/builder" className="form-create"><Plus size={18}/> New form</Link>}
      </div>
      {isError ? <button className="btn-secondary" onClick={() => refetch()}>Couldn’t load forms. Retry</button>
        : isLoading ? <p role="status">Loading forms…</p> : !data.items.length ?
        <div className="card p-10 text-center"><ClipboardList className="mx-auto mb-3"/>{isAdmin ? 'Create your first form to start collecting responses.' : 'No open forms right now.'}</div> :
        <div className="grid gap-4 md:grid-cols-2">
          {data.items.map((f:any) => {
            const done = f.submitted && f.settings?.one_response_per_student !== false;
            const url = '/dashboard/forms/' + f.id;
            const status = f.status !== 'Published' ? f.status : new Date(f.close_date).getTime() < Date.now() && f.close_date ? 'Expired' : new Date(f.publish_date).getTime() > Date.now() ? 'Scheduled' : 'Published';
            return <article key={f.id} className="card form-tile">
              <div className="flex justify-between items-center gap-3"><span className="form-state">{f.submitted ? 'Submitted' : status}</span>
                <small>{f.question_count} {f.question_count === 1 ? 'question' : 'questions'}{isAdmin && ' · ' + f.response_count + (f.response_count === 1 ? ' response' : ' responses')}</small></div>
              <h2>{f.title}</h2>
              {f.description && <p className="line-clamp-3">{f.description}</p>}
              {f.close_date && <small>Closes {new Date(f.close_date).toLocaleString()}</small>}
              <div className="form-actions">
                {!done && <Link href={url+'/fill'}>{isAdmin ? 'Preview' : f.submitted ? 'Respond again' : 'Fill form →'}</Link>}
                {done && <span>Response received</span>}
                {isAdmin && <>
                  {!f.response_count && <Link href={'/dashboard/forms/builder/?edit='+f.id}>Edit</Link>}
                  <Link href={url+'/responses'}>Responses</Link>
                  <button disabled={change.isPending} onClick={() => change.mutate({id:f.id,status:f.status==='Published'?'Closed':'Published'})}>{f.status==='Published'?'Close':'Publish'}</button>
                  <button disabled={change.isPending} aria-label={'Delete '+f.title} onClick={() => {
                    if (confirm('Permanently delete this form and its responses?')) change.mutate({id:f.id});
                  }}><Trash2 size={17}/></button>
                </>}
              </div>
            </article>;
          })}
        </div>}
      {data?.pages > 1 && <div className="form-actions"><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
        {page} / {data.pages}<button disabled={page>=data.pages} onClick={()=>setPage(page+1)}>Next</button></div>}
    </section>
  );
}
