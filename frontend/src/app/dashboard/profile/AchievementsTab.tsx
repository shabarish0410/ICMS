import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { achievementsAPI, uploadsAPI } from '@/services/api';
import { useAuth } from '@/context/AuthContext';
import {
  formatAchievementDate,
  getAchievementErrorMessage,
  getAchievementRequestStatus,
  normalizeAchievementsResponse,
} from '@/lib/achievement-response';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { sanitizeUrl } from '@/lib/sanitize';

export default function AchievementsTab() {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [issuer, setIssuer] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { user, isStudent } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ['profile-achievements', user?.id];

  const {
    data: achievements = [],
    isPending: loading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: async () => normalizeAchievementsResponse((await achievementsAPI.listMy()).data),
    enabled: Boolean(user?.id && isStudent),
    staleTime: 30_000,
    retry: (failureCount, requestError: unknown) =>
      getAchievementRequestStatus(requestError) !== 401 &&
      getAchievementRequestStatus(requestError) !== 403 &&
      failureCount < 1,
  });

  useEffect(() => {
    if (isError) {
      console.error('Achievement list request failed.', { status: getAchievementRequestStatus(error) });
    }
  }, [error, isError]);

  const refreshAchievements = async () => {
    await queryClient.invalidateQueries({ queryKey });
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;

    const validTypes = ['image/jpeg', 'image/png', 'application/pdf'];
    const extension = selected.name.toLowerCase().split('.').pop() || '';
    if (!validTypes.includes(selected.type) || !['jpg', 'jpeg', 'png', 'pdf'].includes(extension)) {
      toast.error('Please upload a JPG, PNG, or PDF file.');
      event.target.value = '';
      return;
    }
    if (selected.size > 5 * 1024 * 1024) {
      toast.error('File size must be less than 5MB.');
      event.target.value = '';
      return;
    }
    setFile(selected);
  };

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setIssuer('');
    setIssueDate('');
    setFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      toast.error('Title is required');
      return;
    }

    setSubmitting(true);
    try {
      let certificateUrl = '';
      if (file) {
        const uploadResponse = await uploadsAPI.upload(file);
        certificateUrl = uploadResponse.data?.file_url || '';
      }

      await achievementsAPI.upload({
        title: title.trim(),
        description,
        issuer,
        issue_date: issueDate || null,
        certificate_url: certificateUrl,
      });

      toast.success('Submitted successfully for review!');
      setIsFormOpen(false);
      resetForm();
      await refreshAchievements();
    } catch (requestError) {
      toast.error(getAchievementErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Are you sure you want to delete this submission?')) return;
    try {
      await achievementsAPI.delete(id);
      toast.success('Deleted successfully');
      await refreshAchievements();
    } catch (requestError) {
      toast.error(getAchievementErrorMessage(requestError));
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'Approved': return <CheckCircle2 className="w-5 h-5 text-emerald-500" />;
      case 'Rejected': return <XCircle className="w-5 h-5 text-red-500" />;
      default: return <Clock className="w-5 h-5 text-amber-500" />;
    }
  };

  if (!isStudent) {
    return (
      <div className="glass-card p-8 text-center">
        <p className="text-dark-600 dark:text-dark-300">Achievements are available for student accounts.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full">
      <div className="flex justify-between items-center bg-dark-50 dark:bg-white/5 p-6 rounded-2xl border border-dark-200 dark:border-white/10">
        <div>
          <h3 className="text-xl font-bold text-dark-900 dark:text-white">Achievements & Certifications</h3>
          <p className="text-dark-500 dark:text-dark-400 mt-1">Manage your portfolio. Submissions require admin approval.</p>
        </div>
        <button type="button" onClick={() => setIsFormOpen((open) => !open)} className="btn-primary">
          {isFormOpen ? <X className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
          {isFormOpen ? 'Close Form' : 'Add New'}
        </button>
      </div>

      {isFormOpen && (
        <motion.form
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="glass-card p-6 md:p-8 space-y-6"
          onSubmit={handleSubmit}
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-dark-600 dark:text-dark-300">Title <span className="text-red-500">*</span></label>
              <input type="text" value={title} onChange={(event) => setTitle(event.target.value)} required placeholder="e.g. AWS Certified Developer" className="w-full px-4 py-3 bg-dark-50 dark:bg-white/5 border border-dark-200 dark:border-white/10 rounded-xl text-dark-900 dark:text-white" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-dark-600 dark:text-dark-300">Issuing Organization</label>
              <input type="text" value={issuer} onChange={(event) => setIssuer(event.target.value)} placeholder="e.g. Amazon Web Services" className="w-full px-4 py-3 bg-dark-50 dark:bg-white/5 border border-dark-200 dark:border-white/10 rounded-xl text-dark-900 dark:text-white" />
            </div>
            <div className="space-y-2 md:col-span-2">
              <label className="text-sm font-semibold text-dark-600 dark:text-dark-300">Description</label>
              <textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Provide details about this achievement..." rows={3} className="w-full px-4 py-3 bg-dark-50 dark:bg-white/5 border border-dark-200 dark:border-white/10 rounded-xl text-dark-900 dark:text-white" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-dark-600 dark:text-dark-300">Issue Date</label>
              <input type="date" value={issueDate} onChange={(event) => setIssueDate(event.target.value)} className="w-full px-4 py-3 bg-dark-50 dark:bg-white/5 border border-dark-200 dark:border-white/10 rounded-xl text-dark-900 dark:text-white" />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-dark-600 dark:text-dark-300">Certificate File (JPG/PNG/PDF)</label>
              <div className="w-full px-4 py-3 bg-dark-50 dark:bg-white/5 border border-dark-200 dark:border-white/10 border-dashed rounded-xl flex items-center gap-3 cursor-pointer hover:bg-dark-100 dark:hover:bg-white/10 transition-colors" onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-5 h-5 text-brand-indigo" />
                <span className="text-dark-600 dark:text-dark-300 flex-1 truncate">{file ? file.name : 'Click to select file...'}</span>
                <input type="file" ref={fileInputRef} className="hidden" accept=".jpg,.jpeg,.png,.pdf" onChange={handleFileChange} />
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-dark-100 dark:border-white/10 pt-6">
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Submit for Review'}
            </button>
          </div>
        </motion.form>
      )}

      <div className="space-y-4">
        {loading ? (
          <div className="glass-card p-8 flex justify-center" role="status" aria-label="Loading achievements">
            <Loader2 className="w-8 h-8 animate-spin text-brand-indigo" />
          </div>
        ) : isError ? (
          <div className="glass-card p-8 text-center flex flex-col items-center gap-3" role="alert">
            <AlertCircle className="w-9 h-9 text-red-500" />
            <h3 className="text-lg font-bold text-dark-900 dark:text-white">Could not load achievements</h3>
            <p className="text-sm text-dark-500 dark:text-dark-400">{getAchievementErrorMessage(error)}</p>
            <button type="button" onClick={() => void refetch()} disabled={isFetching} className="btn-primary mt-2">
              {isFetching && <Loader2 className="w-4 h-4 animate-spin" />}
              {isFetching ? 'Trying again�?�' : 'Try again'}
            </button>
          </div>
        ) : achievements.length === 0 ? (
          <div className="glass-card p-12 text-center flex flex-col items-center">
            <FileText className="w-12 h-12 text-dark-300 mb-4" />
            <h4 className="text-lg font-bold text-dark-900 dark:text-white">No achievements yet</h4>
            <p className="text-dark-500 dark:text-dark-400 mt-2">Your achievements will appear here once they are recorded.</p>
          </div>
        ) : (
          achievements.map((item) => {
            const status = item.status || 'Pending';
            const issueDateLabel = formatAchievementDate(item.issue_date);
            const createdDateLabel = formatAchievementDate(item.created_at);
            const certificateUrl = sanitizeUrl(item.certificate_url, { allowDataImage: true });

            return (
              <motion.div key={item.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="glass-card p-6 flex flex-col md:flex-row gap-6 items-start">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h4 className="text-lg font-bold text-dark-900 dark:text-white">{item.title || 'Untitled achievement'}</h4>
                    <span className={`px-2.5 py-1 text-xs font-bold rounded-lg flex items-center gap-1.5
                      ${status === 'Approved' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' : ''}
                      ${status === 'Rejected' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' : ''}
                      ${status === 'Pending' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' : ''}
                    `}>
                      {getStatusIcon(status)} {status}
                    </span>
                  </div>
                  {(item.issuer || issueDateLabel || createdDateLabel) && (
                    <p className="text-sm font-semibold text-brand-indigo dark:text-brand-cyan mb-2">
                      {item.issuer && <span>{item.issuer}</span>}
                      {item.issuer && issueDateLabel && ' A� '}
                      {issueDateLabel && <span>Issued {issueDateLabel}</span>}
                      {(item.issuer || issueDateLabel) && createdDateLabel && ' A� '}
                      {createdDateLabel && <span>Submitted {createdDateLabel}</span>}
                    </p>
                  )}
                  {item.description && <p className="text-sm text-dark-600 dark:text-dark-300 mb-4 leading-relaxed">{item.description}</p>}
                  {status === 'Rejected' && item.rejection_reason && (
                    <div className="bg-red-50 dark:bg-red-900/20 p-3 rounded-xl border border-red-100 dark:border-red-900/30 mt-2">
                      <p className="text-sm text-red-800 dark:text-red-300"><span className="font-bold">Rejection Reason:</span> {item.rejection_reason}</p>
                    </div>
                  )}
                  {certificateUrl && (
                    <a href={certificateUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 mt-4 text-sm font-medium text-brand-indigo hover:underline">
                      <FileText className="w-4 h-4" /> View Certificate Document
                    </a>
                  )}
                </div>
                {status === 'Pending' && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void handleDelete(Number(item.id))} aria-label={`Delete ${item.title}`} className="p-2.5 bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-900/20 dark:hover:bg-red-900/40 dark:text-red-400 rounded-xl transition-colors">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                )}
              </motion.div>
            );
          })
        )}
      </div>
    </div>
  );
}

