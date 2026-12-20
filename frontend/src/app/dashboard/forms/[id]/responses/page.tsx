'use client';
import { sanitizeUrl } from '@/lib/sanitize';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { formsAPI, exportsAPI } from '@/services/api';
import { ArrowLeft, Download } from 'lucide-react';
import toast from 'react-hot-toast';

export default function FormResponsesPage() {
  const { id } = useParams();
  const router = useRouter();
  

  const [page, setPage] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const size = 20;

  const handleExport = async (format: 'csv' | 'excel') => {
    try {
      setIsExporting(true);
      const res = await exportsAPI.formResponses(Number(id), format);
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Form_${id}_Responses.${format === 'csv' ? 'csv' : 'xlsx'}`);
      document.body.appendChild(link);
      link.click();
      link.remove(); URL.revokeObjectURL(url);
      toast.success(`Exported as ${format.toUpperCase()}`);
    } catch (err: any) {
      console.error('Export error:', err);
      toast.error('Failed to export responses');
    } finally {
      setIsExporting(false);
    }
  };


  const form = useQuery({
    queryKey: ['forms', id],
    queryFn: async () => (await formsAPI.get(Number(id))).data
  });
  const results = useQuery({
    queryKey: ['forms', id, 'responses', page],
    queryFn: async () => (await formsAPI.responses(Number(id), {page, size})).data
  });
  if (form.isError || results.isError) return <p>Responses are unavailable. Refresh to try again.</p>;
  if (!form.data || !results.data) return <p>Loading responses…</p>;
  const {items, total, pages} = results.data;
  const choices = form.data.questions.filter((q:any) => q.options?.length &&
    ['Multiple Choice','Dropdown','Checkboxes'].includes(q.type));
  return <section className="form-space max-w-4xl mx-auto">
    <button onClick={() => router.push('/dashboard/forms')} className="flex items-center gap-2 py-3"><ArrowLeft size={16}/> All forms</button>
    <div className="form-mast">
      <div><p>{total} {total === 1 ? 'response' : 'responses'}</p><h1>{form.data.title}</h1><span>Open a student’s response to review their answers.</span></div>
      <div className="flex gap-2">{(['csv','excel'] as const).map(format =>
        <button disabled={isExporting} key={format} className="form-create" onClick={()=>handleExport(format)}>
          <Download size={16}/>{format.toUpperCase()}
        </button>)}</div>
    </div>
    {!!items.length && !!choices.length && <details className="card form-response">
      <summary><strong>Choice summary</strong>
        <small className="block mt-1">{pages > 1 ? 'Page ' + page + ' · ' : ''}{items.length} {items.length === 1 ? 'response' : 'responses'} in this summary</small>
      </summary>
      {choices.map((q:any) => <section className="py-4 border-t" key={q.id}>
        <h2 className="font-bold mb-3">{q.question}</h2>
        {q.options.map((option:any) => {
          const count = items.filter((row:any) => {
            const value = row.answers?.find((a:any) => a.question_id === q.id)?.answer;
            if (q.type !== 'Checkboxes') return value === option.option_text;
            try {
              const selected = JSON.parse(value);
              return Array.isArray(selected) && selected.includes(option.option_text);
            } catch { return false; }
          }).length;
          return <div className="my-3" key={option.id}>
            <div className="flex justify-between gap-3"><span>{option.option_text}</span><strong>{count}</strong></div>
            <progress className="w-full h-2 accent-blue-500" value={count} max={items.length}/>
          </div>;
        })}
      </section>)}
    </details>}
    {!items.length && <p className="card p-6">No responses yet.</p>}
    {items.map((row:any) => <details className="card form-response" key={row.id}>
      <summary><strong>{row.student?.user?.full_name || 'Student'}</strong> · {row.student?.user?.ic_number}
        <small className="block mt-1">{new Date(row.submitted_at).toLocaleString()}</small>
      </summary>
      {form.data.questions.map((q:any) => {
        const a = row.answers?.find((answer:any) => answer.question_id === q.id);
        const url = sanitizeUrl(a?.file_path);
        return <div className="py-4 border-t" key={q.id}>
          <strong>{q.question}</strong>
          <p className="whitespace-pre-wrap mt-2">{url ? <a href={url} className="underline" target="_blank" rel="noopener noreferrer">{a.answer || 'Open file'}</a> : displayAnswer(q.type,a?.answer)}</p>
        </div>;
      })}
    </details>)}
    {pages>1 && <div className="form-actions"><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
      {page} / {pages}<button disabled={page>=pages} onClick={()=>setPage(page+1)}>Next</button></div>}
  </section>;
}

function displayAnswer(type:string, value?:string) {
  if (!value) return 'No answer';
  if (type === 'Checkboxes') {
    try {
      const values = JSON.parse(value);
      if (Array.isArray(values)) return values.join(', ');
    } catch { return value; }
  }
  return value;
}
