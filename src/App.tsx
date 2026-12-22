import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileUp, Users, Printer, Trash2, CheckCircle2, Layers,
  Search, FolderOpen, Zap, ShieldCheck, Grid2X2, AlertTriangle, CheckSquare, Square, MapPin,
  Download, SlidersHorizontal, Eye, X, Edit3
} from 'lucide-react';

declare global {
  interface Window {
    api: {
      rpc: (method: string, params?: any) => Promise<any>;
      pickPdf: () => Promise<string | null>;
      pickImage: () => Promise<string | null>;
      pickSavePdf: (defaultName?: string) => Promise<string | null>;
      pickSaveBackup: () => Promise<string | null>;
      pickDatabaseBackup: () => Promise<string | null>;
      pickFolder: () => Promise<string | null>;
      openInFolder: (filePath: string) => Promise<void>;
    };
  }
}

const DEFAULT_TEMPLATE_LAYOUT = {
  voter: { x: 0, y: 64, w: 68, h: 32 },
  center: { x: 1, y: 49, w: 66, h: 7 },
  area: { x: 1, y: 57, w: 42, h: 6 },
  ward: { x: 43, y: 57, w: 24, h: 6 },
  date: { x: 1, y: 43, w: 66, h: 5 }
};
type TemplateLayer = keyof typeof DEFAULT_TEMPLATE_LAYOUT;

const localFileUrl = (filePath: string) => {
  const normalized = filePath.replace(/\\/g, '/');
  const absolutePath = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return `file://${encodeURI(absolutePath).replace(/#/g, '%23')}`;
};

const formatBengaliDate = (value: string) => {
  const normalized = String(value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  const formatted = match ? `${match[3]}-${match[2]}-${match[1]}` : normalized;
  return formatted.replace(/\d/g, digit => '০১২৩৪৫৬৭৮৯'[Number(digit)]);
};

type SuggestionInputProps = {
  label: string;
  listId: string;
  value: string;
  options: string[];
  placeholder: string;
  onChange: (value: string) => void;
};

function SuggestionInput({
  label, listId, value, options, placeholder, onChange
}: SuggestionInputProps) {
  return (
    <label className="suggestion-field text-xs text-slate-300 flex flex-col gap-2">
      <span>{label}</span>
      <input
        list={listId}
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm"
      />
      <span className="suggestion-hint">
        {options.length
          ? `সংরক্ষিত ${options.length}টি মান থেকে বাছুন, অথবা নতুন লিখুন`
          : 'নতুন মান লিখুন; ইম্পোর্ট হলে পরে বাছাইয়ের জন্য সেভ থাকবে'}
      </span>
    </label>
  );
}

export default function App() {
  const [tab, setTab] = useState<'import' | 'locations' | 'candidates' | 'generate' | 'settings'>('import');
  const [uiLang, setUiLang] = useState<'bn' | 'en'>('bn');
  const tr = (bn: string, en: string) => uiLang === 'bn' ? bn : en;
  const [imports, setImports] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [stats, setStats] = useState({ imports: 0, crops: 0, candidates: 0 });
  const [status, setStatus] = useState<{ type: 'ok' | 'warn' | 'err'; text: string; filePath?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters
  const [searchGeo, setSearchGeo] = useState('');
  const [filterGender, setFilterGender] = useState<'all' | 'male' | 'female'>('all');

  // Import form
  const [pdfPath, setPdfPath] = useState('');
  const [district, setDistrict] = useState('লক্ষ্মীপুর');
  const [upazila, setUpazila] = useState('রায়পুর');
  const [unionName, setUnionName] = useState('সোনাপুর');
  const [ward, setWard] = useState('৭');
  const [pollingCenter, setPollingCenter] = useState('');
  const [voterArea, setVoterArea] = useState('চর বগা');
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [skipFirstPage, setSkipFirstPage] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [cropSamples, setCropSamples] = useState<any[]>([]);
  const [storageRoot, setStorageRoot] = useState('');
  const [qualityDpi, setQualityDpi] = useState(200);
  const settingsLoaded = useRef(false);
  const [filterDistrict, setFilterDistrict] = useState('');
  const [filterUpazila, setFilterUpazila] = useState('');
  const [filterUnion, setFilterUnion] = useState('');
  const [filterWard, setFilterWard] = useState('');
  const [filterCenter, setFilterCenter] = useState('');

  // Candidate form
  const [editingCandidateId, setEditingCandidateId] = useState<number | null>(null);
  const [candName, setCandName] = useState('');
  const [candPos, setCandPos] = useState('');
  const [symbolName, setSymbolName] = useState('');
  const [sloganTop, setSloganTop] = useState('');
  const [electionDate, setElectionDate] = useState('');
  const [photoPath, setPhotoPath] = useState('');
  const [symbolPath, setSymbolPath] = useState('');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [templatePath, setTemplatePath] = useState('');
  const [designAspect, setDesignAspect] = useState(1.5);
  const [templateLayout, setTemplateLayout] = useState(DEFAULT_TEMPLATE_LAYOUT);
  const designRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ layer: TemplateLayer; x: number; y: number; startX: number; startY: number } | null>(null);
  const resizeRef = useRef<{ layer: TemplateLayer; w: number; h: number; startX: number; startY: number } | null>(null);
  useEffect(() => {
    let active = true;
    if (!templatePath) {
      setDesignAspect(1.5);
      return () => { active = false; };
    }
    const image = new Image();
    image.onload = () => {
      if (active && image.naturalHeight) setDesignAspect(image.naturalWidth / image.naturalHeight);
    };
    image.onerror = () => { if (active) setDesignAspect(1.5); };
    image.src = localFileUrl(templatePath);
    return () => { active = false; };
  }, [templatePath]);

  // Generate & Batch form
  const [selImport, setSelImport] = useState<number>(0);
  const [batchIds, setBatchIds] = useState<number[]>([]);
  const [selCandidate, setSelCandidate] = useState<number>(0);
  const [perPage, setPerPage] = useState<number>(4);
  const [pageSize, setPageSize] = useState<string>('A4');
  const [marginMm, setMarginMm] = useState(5);
  const [gapMm, setGapMm] = useState(2);
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [printMode, setPrintMode] = useState<'normal' | 'cut_stack'>('normal');
  const [centerOverride, setCenterOverride] = useState('');
  const [areaOverride, setAreaOverride] = useState('');
  const [wardOverride, setWardOverride] = useState('');

  const geoOptions = useMemo(() => ({
    district: [...new Set(imports.map(i => i.district).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn')),
    upazila: [...new Set(imports.map(i => i.upazila).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn')),
    union: [...new Set(imports.map(i => i.union_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn')),
    ward: [...new Set(imports.map(i => i.ward).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn')),
    center: [...new Set(imports.map(i => i.polling_center).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn')),
    area: [...new Set(imports.map(i => i.voter_area).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'bn'))
  }), [imports]);
  const [locationDistrict, setLocationDistrict] = useState('');
  const [locationUpazila, setLocationUpazila] = useState('');
  const [locationUnion, setLocationUnion] = useState('');
  const [locationWard, setLocationWard] = useState('');
  const locationHierarchy = useMemo(() => {
    const districts = [...new Set(imports.map(i => i.district).filter(Boolean))];
    const upazilas = locationDistrict
      ? [...new Set(imports.filter(i => i.district === locationDistrict).map(i => i.upazila).filter(Boolean))]
      : [];
    const unions = locationDistrict && locationUpazila
      ? [...new Set(imports.filter(i => i.district === locationDistrict && i.upazila === locationUpazila).map(i => i.union_name).filter(Boolean))]
      : [];
    const wards = locationDistrict && locationUpazila && locationUnion
      ? [...new Set(imports.filter(i => i.district === locationDistrict && i.upazila === locationUpazila && i.union_name === locationUnion).map(i => i.ward).filter(Boolean))]
      : [];
    const centers = locationDistrict && locationUpazila && locationUnion && locationWard
      ? [...new Set(imports.filter(i => i.district === locationDistrict && i.upazila === locationUpazila && i.union_name === locationUnion && i.ward === locationWard).map(i => i.polling_center).filter(Boolean))]
      : [];
    return { districts, upazilas, unions, wards, centers };
  }, [imports, locationDistrict, locationUpazila, locationUnion, locationWard]);

  const loadAll = async () => {
    try {
      const [imps, cands, st, settings] = await Promise.all([
        window.api.rpc('get_imports'),
        window.api.rpc('get_candidates'),
        window.api.rpc('get_stats'),
        window.api.rpc('get_settings')
      ]);
      setImports(imps || []);
      setCandidates(cands || []);
      setStats(st || { imports: 0, crops: 0, candidates: 0 });
      setStorageRoot(settings?.storage_root || '');
      if (!settingsLoaded.current) {
        setQualityDpi(settings?.quality_dpi || 200);
        setPageSize(settings?.default_page_size || 'A4');
        setPerPage(settings?.default_per_page || 4);
        setOrientation(settings?.default_orientation || 'auto');
        setPrintMode(settings?.default_print_mode === 'cut_stack' ? 'cut_stack' : 'normal');
        settingsLoaded.current = true;
      }
      if (imps?.length && !selImport) {
        setSelImport(imps[0].id);
        setDistrict(imps[0].district || '');
        setUpazila(imps[0].upazila || '');
        setUnionName(imps[0].union_name || '');
        setWard(imps[0].ward || '');
        setPollingCenter(imps[0].polling_center || '');
        setVoterArea(imps[0].voter_area || '');
        setCenterOverride(imps[0].polling_center || '');
        setAreaOverride(imps[0].voter_area || '');
        setWardOverride(imps[0].ward || '');
      }
      if (cands?.length && !selCandidate) setSelCandidate(cands[0].id);
    } catch (e: any) {
      setStatus({ type: 'err', text: e.message });
    }
  };

  useEffect(() => { loadAll(); }, []);

  const loadPdfPreview = async (path: string) => {
    if (!path) {
      setCropSamples([]);
      return;
    }
    setPreviewLoading(true);
    try {
      // Only render up to three voter examples. Do not render/show the full page grid.
      const samples = await window.api.rpc('preview_crop_samples', {
        file_path: path, skip_first_page: skipFirstPage, sample_count: 1
      });
      setCropSamples(samples?.samples || []);
    } catch (e: any) {
      setCropSamples([]);
      setStatus({ type: 'warn', text: tr('নমুনা ক্রপ তৈরি হয়নি: ', 'Sample crop could not be created: ') + e.message });
    } finally {
      setPreviewLoading(false);
    }
  };

  useEffect(() => {
    if (pdfPath) loadPdfPreview(pdfPath);
  }, [pdfPath, skipFirstPage]);

  const filteredImports = useMemo(() => {
    return imports.filter(i => {
      if (filterGender !== 'all' && i.gender !== filterGender) return false;
      if (filterDistrict && i.district !== filterDistrict) return false;
      if (filterUpazila && i.upazila !== filterUpazila) return false;
      if (filterUnion && i.union_name !== filterUnion) return false;
      if (filterWard && i.ward !== filterWard) return false;
      if (filterCenter && i.polling_center !== filterCenter) return false;
      if (!searchGeo.trim()) return true;
      const hay = `${i.file_name || ''} ${i.district} ${i.upazila} ${i.union_name} ${i.ward} ${i.polling_center || ''} ${i.voter_area}`.toLowerCase();
      return hay.includes(searchGeo.trim().toLowerCase());
    });
  }, [imports, filterGender, searchGeo, filterDistrict, filterUpazila, filterUnion, filterWard, filterCenter]);

  const toggleBatch = (id: number) => {
    setBatchIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const canImport = Boolean(
    pdfPath && district.trim() && upazila.trim() && unionName.trim() &&
    ward.trim() && voterArea.trim()
  );

  const downloadImportPdf = async (imp: any) => {
    const outPath = await window.api.pickSavePdf(imp.file_name || `voter-list-W${imp.ward}.pdf`);
    if (!outPath) return;
    setBusy(true);
    try {
      await window.api.rpc('export_import_pdf', { id: imp.id, output_path: outPath });
      setStatus({ type: 'ok', text: tr('মূল PDF ডাউনলোড হয়েছে!', 'Original PDF downloaded!'), filePath: outPath });
    } catch (e: any) {
      setStatus({ type: 'err', text: tr('ডাউনলোড ব্যর্থ: ', 'Download failed: ') + e.message });
    } finally {
      setBusy(false);
    }
  };

  const deleteImport = async (imp: any) => {
    if (!window.confirm(tr(`${imp.file_name} ডিলেট করবেন? সংশ্লিষ্ট ক্রপও মুছে যাবে।`, `Delete ${imp.file_name}? All related crops will also be removed.`))) return;
    setBusy(true);
    try {
      const res = await window.api.rpc('delete_import', { id: imp.id });
      setStatus({ type: 'ok', text: tr('ইমপোর্ট ও সংশ্লিষ্ট ক্রপ সফলভাবে ডিলেট হয়েছে।', 'Import and related crops deleted successfully.') });
      await loadAll();
    } catch (e: any) {
      setStatus({ type: 'err', text: tr('ডিলেট ব্যর্থ: ', 'Delete failed: ') + e.message });
    } finally {
      setBusy(false);
    }
  };


  const handleUpdateImportMetadata = async () => {
    if (!selImport) return setStatus({ type: 'warn', text: 'আগে তালিকা ট্যাব থেকে একটি ভোটার তালিকা নির্বাচন করুন।' });
    setBusy(true);
    try {
      await window.api.rpc('update_import_metadata', {
        import_id: selImport, district, upazila, union_name: unionName,
        ward, polling_center: pollingCenter, voter_area: voterArea
      });
      await loadAll();
      setCenterOverride(pollingCenter);
      setAreaOverride(voterArea);
      setWardOverride(ward);
      setStatus({ type: 'ok', text: 'নির্বাচিত ভোটার তালিকার কেন্দ্র, এলাকা ও ওয়ার্ডের তথ্য আপডেট হয়েছে।' });
    } catch (e: any) {
      setStatus({ type: 'err', text: 'তথ্য আপডেট হয়নি: ' + e.message });
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!pdfPath) return setStatus({ type: 'warn', text: 'প্রথমে একটি ভোটার তালিকা PDF নির্বাচন করুন।' });
    if (!district.trim() || !upazila.trim() || !unionName.trim() || !ward.trim() || !voterArea.trim()) {
      return setStatus({ type: 'warn', text: 'জেলা, উপজেলা, ইউনিয়ন, ওয়ার্ড ও ভোটার এলাকা নির্বাচন করুন অথবা লিখুন।' });
    }
    setBusy(true);
    setStatus({ type: 'ok', text: 'বর্ডার-ছাড়া ক্রপ ও SHA-256 চেক চলছে...' });
    try {
      const res = await window.api.rpc('import_pdf', {
        file_path: pdfPath, district, upazila, union_name: unionName,
        ward, polling_center: pollingCenter, voter_area: voterArea,
        gender, cols: 0, rows: 0, skip_first_page: skipFirstPage, dpi: 155
      });
      setStatus({ type: res.duplicate ? 'warn' : 'ok', text: res.message });
      await loadAll();
    } catch (e: any) {
      setStatus({ type: 'err', text: 'ইম্পোর্ট এরর: ' + e.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCandidate = async () => {
    if (!candName.trim()) return setStatus({ type: 'warn', text: 'প্রার্থীর নাম লিখুন।' });
    setBusy(true);
    try {
      await window.api.rpc('save_candidate', {
        ...(editingCandidateId ? { id: editingCandidateId } : {}), name: candName, position: candPos, symbol_name: symbolName,
        slogan_top: sloganTop, election_date: electionDate, photo_path: photoPath, symbol_path: symbolPath,
        template_path: templatePath, template_layout: JSON.stringify(templateLayout)
      });
      const wasEditing = !!editingCandidateId;
      setEditingCandidateId(null); setCandName(''); setCandPos(''); setSymbolName(''); setSloganTop('');
      setPhotoPath(''); setSymbolPath(''); setTemplatePath(''); setElectionDate('');
      setTemplateLayout(DEFAULT_TEMPLATE_LAYOUT);
      setStatus({ type: 'ok', text: wasEditing ? 'প্রার্থীর তথ্য আপডেট হয়েছে!' : 'প্রার্থী প্রোফাইল সফলভাবে সেভ হয়েছে!' });
      await loadAll();
    } catch (e: any) {
      setStatus({ type: 'err', text: 'এরর: ' + e.message });
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate = async () => {
    if (!selImport || !selCandidate) return setStatus({ type: 'warn', text: 'ভোটার তালিকা এবং প্রার্থী নির্বাচন করুন।' });
    const impObj = imports.find(i => i.id === selImport);
    const wardLabel = impObj?.ward || 'All';
    const modeLabel = printMode === 'cut_stack' ? 'CutStack' : 'Normal';
    const outPath = await window.api.pickSavePdf(`VoterSlips_Ward${wardLabel}_${perPage}up_${modeLabel}.pdf`);
    if (!outPath) return;
    setBusy(true);
    setStatus({ type: 'ok', text: 'অটো-অ্যাডজাস্ট গ্রিডে দ্রুত PDF তৈরি হচ্ছে...' });
    try {
      const res = await window.api.rpc('generate_pdf', {
        import_id: selImport, candidate_id: selCandidate, output_path: outPath,
        per_page: perPage, page_size: pageSize, margin_mm: marginMm, gap_mm: gapMm,
        polling_center: centerOverride, voter_area: areaOverride, ward: wardOverride,
        orientation, quality_dpi: qualityDpi, print_mode: printMode
      });
      setStatus({
        type: 'ok',
        text: `${res.elapsed_sec}s-এ ${res.total_slips}টি স্লিপ (${res.total_pages} পেজ) তৈরি হয়েছে!`,
        filePath: res.output_path
      });
    } catch (e: any) {
      setStatus({ type: 'err', text: 'PDF এরর: ' + e.message });
    } finally {
      setBusy(false);
    }
  };

  const handleBatchGenerate = async () => {
    if (!batchIds.length || !selCandidate) {
      return setStatus({ type: 'warn', text: 'ব্যাচ এক্সপোর্টের জন্য অন্তত ১টি তালিকা ও ১টি প্রার্থী নির্বাচন করুন।' });
    }
    const outDir = await window.api.pickFolder();
    if (!outDir) return;
    setBusy(true);
    setStatus({ type: 'ok', text: `${batchIds.length}টি তালিকার ব্যাচ PDF তৈরি হচ্ছে...` });
    try {
      const res = await window.api.rpc('generate_batch_pdfs', {
        import_ids: batchIds, candidate_id: selCandidate, output_dir: outDir,
        per_page: perPage, page_size: pageSize, margin_mm: marginMm, gap_mm: gapMm,
        orientation, quality_dpi: qualityDpi, print_mode: printMode
      });
      setStatus({
        type: res.failed?.length ? 'warn' : 'ok',
        text: `ব্যাচ সম্পন্ন! ${res.elapsed_sec}s-এ ${res.files_generated}টি PDF (${res.total_slips} স্লিপ) সেভ হয়েছে${res.failed?.length ? `; ${res.failed.length}টি ব্যর্থ` : ''}.`,
        filePath: outDir
      });
    } catch (e: any) {
      setStatus({ type: 'err', text: 'ব্যাচ এরর: ' + e.message });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async () => {
    try {
      await window.api.rpc('save_pdf_settings', {
        quality_dpi: qualityDpi,
        default_page_size: pageSize,
        default_per_page: perPage,
        default_orientation: orientation,
        default_print_mode: printMode
      });
      setStatus({ type: 'ok', text: tr('PDF সেটিংস সংরক্ষিত হয়েছে।', 'PDF settings saved.') });
    } catch (e: any) {
      setStatus({ type: 'err', text: tr('সেটিংস সংরক্ষণ হয়নি: ', 'Settings were not saved: ') + e.message });
    }
  };

  const handleDatabaseBackup = async () => {
    const outputPath = await window.api.pickSaveBackup();
    if (!outputPath) return;
    try {
      await window.api.rpc('backup_database', { output_path: outputPath });
      setStatus({ type: 'ok', text: tr('ডাটাবেস ব্যাকআপ তৈরি হয়েছে। PDF ফাইলগুলো তাদের সংরক্ষণ ফোল্ডারে আলাদাভাবে রাখুন।', 'Database backup created. Keep source PDFs in their storage folder separately.'), filePath: outputPath });
    } catch (e: any) {
      setStatus({ type: 'err', text: tr('ব্যাকআপ তৈরি হয়নি: ', 'Backup failed: ') + e.message });
    }
  };

  const handleDatabaseRestore = async () => {
    const inputPath = await window.api.pickDatabaseBackup();
    if (!inputPath) return;
    if (!window.confirm(tr('বর্তমান তালিকা ও প্রার্থী ডাটাবেস ব্যাকআপ দিয়ে প্রতিস্থাপন হবে। চালিয়ে যাবেন?', 'The current lists and candidates database will be replaced by this backup. Continue?'))) return;
    try {
      await window.api.rpc('restore_database', { input_path: inputPath });
      settingsLoaded.current = false;
      await loadAll();
      setStatus({ type: 'ok', text: tr('ডাটাবেস Restore সম্পন্ন হয়েছে।', 'Database restore completed.') });
    } catch (e: any) {
      setStatus({ type: 'err', text: tr('Restore ব্যর্থ: ', 'Restore failed: ') + e.message });
    }
  };

  const startEditCandidate = (c: any) => {
    setEditingCandidateId(c.id); setCandName(c.name || ''); setCandPos(c.position || '');
    setSymbolName(c.symbol_name || ''); setSloganTop(c.slogan_top || '');
    setElectionDate(c.election_date || '');
    setPhotoPath(c.photo_path || ''); setSymbolPath(c.symbol_path || '');
    setTemplatePath(c.template_path || '');
    try {
      const saved = JSON.parse(c.template_layout || '{}');
      setTemplateLayout(Object.fromEntries(
        Object.entries(DEFAULT_TEMPLATE_LAYOUT).map(([key, fallback]) => [
          key, { ...fallback, ...(saved[key] || {}) }
        ])
      ) as typeof DEFAULT_TEMPLATE_LAYOUT);
    } catch {
      setTemplateLayout(DEFAULT_TEMPLATE_LAYOUT);
    }
    setTab('candidates');
  };

  const selectedImpObj = imports.find(i => i.id === selImport);
  const selectedCandObj = candidates.find(c => c.id === selCandidate);
  const [selectedTemplateAspect, setSelectedTemplateAspect] = useState(0);
  useEffect(() => {
    let active = true;
    if (!selectedCandObj?.template_path) {
      setSelectedTemplateAspect(0);
      return () => { active = false; };
    }
    const image = new Image();
    image.onload = () => {
      if (active && image.naturalHeight) setSelectedTemplateAspect(image.naturalWidth / image.naturalHeight);
    };
    image.onerror = () => { if (active) setSelectedTemplateAspect(0); };
    image.src = localFileUrl(selectedCandObj.template_path);
    return () => { active = false; };
  }, [selectedCandObj?.template_path]);
  const previewGrid = useMemo(() => {
    const paperSizes: Record<string, [number, number]> = {
      A4: [595.27, 841.89], LEGAL: [612, 1008], LETTER: [612, 792]
    };
    let [pageW, pageH] = paperSizes[pageSize] || paperSizes.A4;
    if (orientation === 'landscape' && pageW < pageH) [pageW, pageH] = [pageH, pageW];
    else if (orientation === 'portrait' && pageW > pageH) [pageW, pageH] = [pageH, pageW];
    else if (orientation === 'auto' && selectedTemplateAspect > 1 && pageW < pageH) [pageW, pageH] = [pageH, pageW];
    const margin = marginMm * 72 / 25.4;
    const gap = gapMm * 72 / 25.4;
    let cols = perPage === 1 ? 1 : perPage === 2 ? 1 : 2;
    let rows = perPage === 1 ? 1 : perPage === 2 ? 2 : perPage / cols;
    if (orientation !== 'portrait' && selectedTemplateAspect > 0) {
      let bestScore = Number.POSITIVE_INFINITY;
      for (let candidateCols = 1; candidateCols <= perPage; candidateCols += 1) {
        if (perPage % candidateCols) continue;
        const candidateRows = perPage / candidateCols;
        const cellW = (pageW - 2 * margin - (candidateCols - 1) * gap) / candidateCols;
        const cellH = (pageH - 2 * margin - (candidateRows - 1) * gap) / candidateRows;
        const score = Math.abs(cellW / cellH - selectedTemplateAspect);
        if (score < bestScore) {
          bestScore = score;
          cols = candidateCols;
          rows = candidateRows;
        }
      }
    }
    return { cols, rows, pageW, pageH };
  }, [pageSize, perPage, marginMm, gapMm, selectedTemplateAspect, orientation]);
  const selectedTemplateLayout = useMemo(() => {
    try {
      const saved = JSON.parse(selectedCandObj?.template_layout || '{}');
      return Object.fromEntries(
        Object.entries(DEFAULT_TEMPLATE_LAYOUT).map(([key, fallback]) => [
          key, { ...fallback, ...(saved[key] || {}) }
        ])
      ) as typeof DEFAULT_TEMPLATE_LAYOUT;
    } catch {
      return DEFAULT_TEMPLATE_LAYOUT;
    }
  }, [selectedCandObj?.template_layout]);
  const selectImport = (id: number) => {
    setSelImport(id);
    const imp = imports.find(item => item.id === id);
    setCenterOverride(imp?.polling_center || '');
    setAreaOverride(imp?.voter_area || '');
    setWardOverride(imp?.ward || '');
    if (imp) {
      setDistrict(imp.district || '');
      setUpazila(imp.upazila || '');
      setUnionName(imp.union_name || '');
      setWard(imp.ward || '');
      setPollingCenter(imp.polling_center || '');
      setVoterArea(imp.voter_area || '');
    }
  };

  const handleDesignPointerDown = (event: React.PointerEvent, layer: TemplateLayer) => {
    const box = templateLayout[layer];
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = { layer, x: box.x, y: box.y, startX: event.clientX, startY: event.clientY };
  };
  const handleDesignPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    const resize = resizeRef.current;
    const bounds = designRef.current?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height) return;
    if (drag) {
      const box = templateLayout[drag.layer];
      const x = Math.max(0, Math.min(100 - box.w, drag.x + (event.clientX - drag.startX) / bounds.width * 100));
      const y = Math.max(0, Math.min(100 - box.h, drag.y + (event.clientY - drag.startY) / bounds.height * 100));
      setTemplateLayout(prev => ({ ...prev, [drag.layer]: { ...prev[drag.layer], x, y } }));
    } else if (resize) {
      const box = templateLayout[resize.layer];
      const w = Math.max(1, Math.min(100 - box.x, resize.w + (event.clientX - resize.startX) / bounds.width * 100));
      const h = Math.max(1, Math.min(100 - box.y, resize.h + (event.clientY - resize.startY) / bounds.height * 100));
      setTemplateLayout(prev => ({ ...prev, [resize.layer]: { ...prev[resize.layer], w, h } }));
    }
  };
  const handleResizePointerDown = (event: React.PointerEvent, layer: TemplateLayer) => {
    const box = templateLayout[layer];
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    resizeRef.current = { layer, w: box.w, h: box.h, startX: event.clientX, startY: event.clientY };
  };
  const handleDesignPointerUp = () => { dragRef.current = null; resizeRef.current = null; };

  return (
    <div className="app-shell flex h-screen bg-[#060913] text-slate-100 overflow-hidden">
      <aside className="app-sidebar w-56 xl:w-72 shrink-0 border-r border-slate-800/80 bg-slate-950/90 p-4 xl:p-6 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3 mb-8">
            <img src="./brand-icon.png" alt="VoterSlip Pro" className="w-11 h-11 rounded-2xl shadow-lg shadow-emerald-500/20" />
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-lg text-white">VoterSlip Pro</h1>
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">v5.3.3</span>
              </div>
              <p className="text-xs text-slate-400">Polling-Center & Batch Suite</p>
            </div>
          </div>

          <nav className="space-y-2">
            {[
              { id: 'import', label: tr('ভোটার তালিকা ইম্পোর্ট', 'Voter List Import'), icon: FileUp },
              { id: 'locations', label: tr('জেলা / উপজেলা / কেন্দ্র', 'District / Area Hierarchy'), icon: MapPin },
              { id: 'candidates', label: tr('প্রার্থী প্রোফাইল', 'Candidate Profiles'), icon: Users },
              { id: 'generate', label: tr('স্লিপ ও ব্যাচ PDF', 'Slip & Batch PDF'), icon: Printer },
              { id: 'settings', label: tr('সেটিংস ও ব্যাকআপ', 'Settings & Backup'), icon: SlidersHorizontal },
            ].map(item => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => setTab(item.id as any)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                    active ? 'bg-gradient-to-r from-emerald-500/20 to-teal-500/10 text-emerald-300 border border-emerald-500/30'
                      : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon size={18} /> {item.label}
                </button>
              );
            })}
          </nav>

          <div className="mt-8 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">{tr('মোট স্লিপ', 'Total slips')}</div>
              <div className="text-lg font-bold text-emerald-400 mt-0.5">{stats.crops}</div>
            </div>
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">{tr('তালিকা', 'Lists')}</div>
              <div className="text-lg font-bold text-amber-400 mt-0.5">{stats.imports}</div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900 p-3.5 text-xs text-slate-400 border border-slate-800">
          <div className="flex items-center gap-1.5 text-emerald-400 font-semibold mb-1">
            <ShieldCheck size={15} /> SHA-256 + Center DB
          </div>
          ইউনিয়ন, ওয়ার্ড, কেন্দ্র ও লিঙ্গ ধরে সেভ থাকে।
        </div>
      </aside>

      <main className="app-main min-w-0 flex-1 p-4 md:p-6 xl:p-8 overflow-y-auto space-y-6">
        <div className="flex justify-end"><button onClick={() => setUiLang(uiLang === 'bn' ? 'en' : 'bn')} className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs text-emerald-300">{uiLang === 'bn' ? 'English' : 'বাংলা'}</button></div>
        {status && (
          <div className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-sm ${
            status.type === 'err' ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : status.type === 'warn' ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}>
            <div className="flex items-center gap-2.5">
              {status.type === 'err' ? <AlertTriangle size={17} /> : <CheckCircle2 size={17} />}
              <span>{status.text}</span>
            </div>
            {status.filePath && (
              <button onClick={() => window.api.openInFolder(status.filePath!)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-200 text-xs font-semibold">
                <FolderOpen size={14} /> ফোল্ডার খুলুন
              </button>
            )}
          </div>
        )}
        <datalist id="district-options">{geoOptions.district.map(v => <option key={v} value={v} />)}</datalist>
        <datalist id="upazila-options">{geoOptions.upazila.map(v => <option key={v} value={v} />)}</datalist>
        <datalist id="union-options">{geoOptions.union.map(v => <option key={v} value={v} />)}</datalist>
        <datalist id="ward-options">{geoOptions.ward.map(v => <option key={v} value={v} />)}</datalist>
        <datalist id="center-options">{geoOptions.center.map(v => <option key={v} value={v} />)}</datalist>
        <datalist id="area-options">{geoOptions.area.map(v => <option key={v} value={v} />)}</datalist>

        {tab === 'import' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold text-white">{tr("ভোটার তালিকা ইম্পোর্ট (কেন্দ্রসহ)", "Import Voter List (with Polling Centre)")}</h2>
                <p className="text-sm text-slate-400">{tr('উপজেলা → ইউনিয়ন → ওয়ার্ড → ভোট কেন্দ্র → ভোটার এলাকা → লিঙ্গ অনুযায়ী সেভ করুন', 'Save by upazila → union → ward → polling centre → voter area → gender')}</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-slate-900 border border-slate-800 text-emerald-300">
                <Zap size={14} /> WAL + Memory-Bounded Import
              </span>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 md:p-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <SuggestionInput label={tr('জেলা', 'District')} listId="district-options" value={district} options={geoOptions.district} onChange={setDistrict} placeholder={tr('জেলা নির্বাচন বা লিখুন', 'Choose or enter district')} />
              <SuggestionInput label={tr('উপজেলা', 'Upazila')} listId="upazila-options" value={upazila} options={geoOptions.upazila} onChange={setUpazila} placeholder={tr('উপজেলা নির্বাচন বা লিখুন', 'Choose or enter upazila')} />
              <SuggestionInput label={tr('ইউনিয়ন', 'Union')} listId="union-options" value={unionName} options={geoOptions.union} onChange={setUnionName} placeholder={tr('ইউনিয়ন নির্বাচন বা লিখুন', 'Choose or enter union')} />
              <SuggestionInput label={tr('ওয়ার্ড নম্বর', 'Ward No.')} listId="ward-options" value={ward} options={geoOptions.ward} onChange={setWard} placeholder={tr('ওয়ার্ড নির্বাচন বা লিখুন', 'Choose or enter ward')} />
              <SuggestionInput label={tr('ভোট কেন্দ্রের নাম', 'Polling Centre')} listId="center-options" value={pollingCenter} options={geoOptions.center} onChange={setPollingCenter} placeholder={tr('কেন্দ্র নির্বাচন বা লিখুন', 'Choose or enter polling centre')} />
              <SuggestionInput label={tr('ভোটার এলাকা', 'Voter Area')} listId="area-options" value={voterArea} options={geoOptions.area} onChange={setVoterArea} placeholder={tr('এলাকা নির্বাচন বা লিখুন', 'Choose or enter voter area')} />
              <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('লিঙ্গ নির্বাচন', 'Gender')}<select value={gender} onChange={e => setGender(e.target.value as any)} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                <option value="male">{tr('পুরুষ ভোটার', 'Male voters')}</option>
                <option value="female">{tr('মহিলা ভোটার', 'Female voters')}</option>
              </select></label>
              <div className="col-span-1 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-200 flex items-center">PDF layout auto-detect · কলাম ও সারি স্বয়ংক্রিয় শনাক্ত</div>
              <div className="sm:col-span-2 xl:col-span-3 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-sky-200">{tr('ভোটার তালিকা সংরক্ষণের ড্রাইভ', 'Voter-list storage drive')}</div>
                  <div className="text-xs text-slate-400 truncate">{storageRoot || tr('ডিফল্ট সংরক্ষণ স্থান', 'Default storage location')}</div>
                </div>
                <button onClick={async () => { const folder = await window.api.pickFolder(); if (!folder) return; try { const saved = await window.api.rpc('set_storage_root', { storage_root: folder }); setStorageRoot(saved.storage_root); setStatus({ type: 'ok', text: tr('নতুন সংরক্ষণ ড্রাইভ সেট হয়েছে। পরবর্তী ইমপোর্ট এখানে সেভ হবে।', 'Storage drive saved. Future imports will be stored here.') }); } catch (e: any) { setStatus({ type: 'err', text: e.message }); } }} className="rounded-lg bg-sky-700 hover:bg-sky-600 px-3 py-2 text-xs font-semibold text-white">{tr('ড্রাইভ নির্বাচন', 'Choose drive')}</button>
              </div>
              <div className="flex gap-2">
                <input value={pdfPath} readOnly placeholder="PDF ফাইল..." className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2.5 text-sm text-slate-400 truncate" />
                <button onClick={async () => { const p = await window.api.pickPdf(); if (p) setPdfPath(p); }} className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm">PDF</button>
              </div>
              <label className="sm:col-span-2 xl:col-span-3 flex items-center gap-2 text-xs text-slate-400">
                <input type="checkbox" checked={skipFirstPage} onChange={e => setSkipFirstPage(e.target.checked)} className="accent-emerald-500" />
                প্রথম পৃষ্ঠা কভার/নির্দেশনা হলে বাদ দিন
              </label>
              {previewLoading && <div className="sm:col-span-2 xl:col-span-3 text-xs text-emerald-300">মূল PDF থেকে নমুনা ভোটার ক্রপ তৈরি হচ্ছে...</div>}
              {cropSamples.length > 0 && (
                <div className="sm:col-span-2 xl:col-span-3 rounded-xl border border-emerald-500/20 bg-slate-950 p-4">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div><div className="text-sm font-semibold text-emerald-300">{tr('নমুনা ভোটার ক্রপ', 'Sample voter crop')}</div><div className="text-xs text-slate-500">{tr('একজন ভোটারের পৃথক সীমানা দেখুন; পাশের ভোটারের তথ্য যুক্ত হবে না।', 'Preview one voter within its own bounds; neighbouring voter data is excluded.')}</div></div>
                    <Eye size={17} className="text-emerald-400" />
                  </div>
                  {cropSamples.slice(0, 1).map((sample: any) => <div key={`${sample.page}-${sample.serial}`} className="rounded-lg border border-slate-700 bg-white p-2"><div className="mb-1 text-[11px] font-semibold text-slate-700">{tr('ক্রমিক', 'Serial')} {sample.serial} · {tr('পৃষ্ঠা', 'Page')} {sample.page}</div><img src={sample.data_url} alt={`Voter ${sample.serial}`} className="max-h-48 w-full object-contain" /></div>)}
                </div>
              )}
              <div className="sm:col-span-2 xl:col-span-3 rounded-xl border border-emerald-500/15 bg-emerald-500/5 px-4 py-3 text-xs text-emerald-100">
                {tr('আগের সেভ করা মান টাইপ করে বাছুন, অথবা নতুন জেলা/এলাকা লিখুন। ইম্পোর্ট সফল হলে নতুন মানও পরেরবারের জন্য সেভ থাকবে।', 'Choose saved values by typing, or enter new locations. New values are saved for future imports.')}
              </div>
              <button disabled={busy || !canImport} onClick={handleImport} className="sm:col-span-2 xl:col-span-3 px-5 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 font-semibold text-sm text-white disabled:opacity-50">
                {busy ? tr('ইম্পোর্ট ও ক্রপ চলছে...', 'Importing and cropping...') : tr('এক ক্লিকে দ্রুত ইম্পোর্ট করুন', 'Import quickly')}
              </button>
              <button disabled={busy || !selImport} onClick={handleUpdateImportMetadata} className="sm:col-span-2 xl:col-span-3 px-4 py-2.5 rounded-xl border border-sky-500/30 bg-sky-500/10 text-sm font-semibold text-sky-200 hover:bg-sky-500/15 disabled:opacity-40">
                নির্বাচিত ভোটার তালিকার কেন্দ্র / এলাকা / ওয়ার্ডের তথ্য আপডেট করুন
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="relative flex-1 max-w-md">
                <Search size={16} className="absolute left-3.5 top-3 text-slate-400" />
                <input value={searchGeo} onChange={e => setSearchGeo(e.target.value)} placeholder={tr('PDF ফাইল, ইউনিয়ন, ওয়ার্ড, কেন্দ্র বা এলাকা খুঁজুন...', 'Search PDF, union, ward, centre or area...')} className="w-full rounded-xl bg-slate-900 border border-slate-800 pl-10 pr-4 py-2.5 text-sm outline-none focus:border-emerald-500" />
              </div>
              <div className="flex gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
                {(['all', 'male', 'female'] as const).map(g => (
                  <button key={g} onClick={() => setFilterGender(g)} className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${filterGender === g ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400'}`}>
                    {g === 'all' ? tr('সব', 'All') : g === 'male' ? tr('পুরুষ', 'Male') : tr('মহিলা', 'Female')}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
              {[
                [tr('জেলা', 'District'), filterDistrict, setFilterDistrict, geoOptions.district],
                [tr('উপজেলা', 'Upazila'), filterUpazila, setFilterUpazila, geoOptions.upazila],
                [tr('ইউনিয়ন', 'Union'), filterUnion, setFilterUnion, geoOptions.union],
                [tr('ওয়ার্ড', 'Ward'), filterWard, setFilterWard, geoOptions.ward],
                [tr('ভোট কেন্দ্র', 'Polling centre'), filterCenter, setFilterCenter, geoOptions.center]
              ].map(([label, value, setter, options]: any) => (
                <label key={label} className="text-[11px] text-slate-400 flex flex-col gap-1.5">{label}
                  <select value={value} onChange={e => setter(e.target.value)} className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-slate-200">
                    <option value="">{tr('সব', 'All')}</option>
                    {options.map((option: string) => <option key={option} value={option}>{option}</option>)}
                  </select>
                </label>
              ))}
              <button onClick={() => { setFilterDistrict(''); setFilterUpazila(''); setFilterUnion(''); setFilterWard(''); setFilterCenter(''); setFilterGender('all'); setSearchGeo(''); }} className="mt-auto rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300">
                {tr('ফিল্টার রিসেট', 'Reset filters')}
              </button>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-x-auto">
              <table className="min-w-[760px] w-full text-sm text-left">
                <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3.5">{tr('জেলা / উপজেলা', 'District / Upazila')}</th>
                    <th className="p-3.5">{tr('ইউনিয়ন / ওয়ার্ড', 'Union / Ward')}</th>
                    <th className="p-3.5">{tr('ভোট কেন্দ্র', 'Polling centre')}</th>
                    <th className="p-3.5">{tr('এলাকা', 'Area')}</th>
                    <th className="p-3.5">{tr('লিঙ্গ', 'Gender')}</th>
                    <th className="p-3.5">{tr('ক্রমিক যাচাই', 'Serial check')}</th>
                    <th className="p-3.5">{tr('স্লিপ', 'Slips')}</th>
                    <th className="p-3.5 text-right">{tr('ব্যবস্থাপনা', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredImports.map(imp => (
                    <tr key={imp.id} className="hover:bg-slate-800/30">
                      <td className="p-3.5">{imp.district} / {imp.upazila}</td>
                      <td className="p-3.5">{imp.union_name} — ওয়ার্ড {imp.ward}</td>
                      <td className="p-3.5 text-slate-200">{imp.polling_center || '—'}</td>
                      <td className="p-3.5 text-slate-300">{imp.voter_area}</td>
                      <td className="p-3.5">
                        <span className={`px-2.5 py-1 rounded-full text-xs ${imp.gender === 'male' ? 'bg-sky-500/15 text-sky-300' : 'bg-pink-500/15 text-pink-300'}`}>
                          {imp.gender === 'male' ? 'পুরুষ' : 'মহিলা'}
                        </span>
                      </td>
                      <td className="p-3.5 text-xs">
                        <div className="text-emerald-300">{imp.serial_verified_count || 0} {tr('যাচাইকৃত', 'verified')}</div>
                        <div className={imp.duplicate_serial_count ? 'text-rose-300' : 'text-slate-500'}>
                          {imp.duplicate_serial_count ? `${imp.duplicate_serial_count} ${tr('ডুপ্লিকেট', 'duplicates')}` : `${imp.serial_unverified_count || 0} ${tr('অযাচাইকৃত', 'unverified')}`}
                        </div>
                      </td>
                      <td className="p-3.5 font-semibold text-emerald-400">{imp.total_crops}</td>
                      <td className="p-3.5">
                        <div className="flex justify-end gap-2">
                          <button title={tr('মূল PDF ডাউনলোড', 'Download original PDF')} onClick={() => downloadImportPdf(imp)} className="rounded-lg border border-sky-500/20 bg-sky-500/10 p-2 text-sky-300 hover:border-sky-400/40"><Download size={15} /></button>
                          <button title={tr('ভোটার তালিকা মুছুন', 'Delete voter list')} disabled={busy} onClick={() => deleteImport(imp)} className="rounded-lg border border-rose-500/20 bg-rose-500/10 p-2 text-rose-400 hover:border-rose-400/40"><Trash2 size={15} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'locations' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-white">{tr('ভৌগোলিক ডাটাবেস', 'Geographic Database')}</h2>
              <p className="text-sm text-slate-400">{tr('জেলা → উপজেলা → ইউনিয়ন → ওয়ার্ড → ভোট কেন্দ্র → লিঙ্গ অনুযায়ী নির্বাচিত PDF দেখুন', 'Browse imported PDFs by district, upazila, union, ward, polling centre and gender')}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              {[
                [tr('জেলা', 'District'), locationDistrict, setLocationDistrict, locationHierarchy.districts],
                [tr('উপজেলা', 'Upazila'), locationUpazila, setLocationUpazila, locationHierarchy.upazilas],
                [tr('ইউনিয়ন', 'Union'), locationUnion, setLocationUnion, locationHierarchy.unions],
                [tr('ওয়ার্ড', 'Ward'), locationWard, setLocationWard, locationHierarchy.wards],
                [tr('ভোট কেন্দ্র', 'Polling centre'), '', null, locationHierarchy.centers]
              ].map(([label, value, setter, options]: any) => (
                <label key={label} className="text-xs text-slate-300 flex flex-col gap-2">{label}
                  {setter ? (
                    <select value={value} onChange={e => { setter(e.target.value); if (label === tr('জেলা', 'District')) { setLocationUpazila(''); setLocationUnion(''); setLocationWard(''); } if (label === tr('উপজেলা', 'Upazila')) { setLocationUnion(''); setLocationWard(''); } if (label === tr('ইউনিয়ন', 'Union')) setLocationWard(''); }} className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm">
                      <option value="">{tr('সব নির্বাচন', 'Select all')}</option>
                      {options.map((option: string) => <option key={option} value={option}>{option}</option>)}
                    </select>
                  ) : (
                    <div className="min-h-10 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm text-slate-400">{options.length ? options.join(', ') : '—'}</div>
                  )}
                </label>
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {imports.filter(i =>
                (!locationDistrict || i.district === locationDistrict) &&
                (!locationUpazila || i.upazila === locationUpazila) &&
                (!locationUnion || i.union_name === locationUnion) &&
                (!locationWard || i.ward === locationWard)
              ).map(i => (
                <div key={i.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
                  <div className="text-sm font-semibold text-white">{i.district} → {i.upazila} → {i.union_name}</div>
                  <div className="mt-2 text-xs text-slate-400">{tr('ওয়ার্ড', 'Ward')} {i.ward} · {i.polling_center || '—'} · {i.voter_area}</div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className={`rounded-full px-2 py-1 text-xs ${i.gender === 'male' ? 'bg-sky-500/15 text-sky-300' : 'bg-pink-500/15 text-pink-300'}`}>{i.gender === 'male' ? tr('পুরুষ', 'Male') : tr('মহিলা', 'Female')}</span>
                    <span className="text-xs text-emerald-400">{i.total_crops} {tr('স্লিপ', 'slips')}</span>
                  </div>
                  <button disabled={busy} onClick={() => deleteImport(i)} className="mt-3 flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300"><Trash2 size={14} /> {tr('ইমপোর্ট মুছুন', 'Delete voter list')}</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'candidates' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-white">{tr("মাল্টি-ক্যান্ডিডেট প্রোফাইল", "Multi-Candidate Profiles")}</h2>
              <p className="text-xs text-emerald-300 mt-1">{tr('প্রার্থীর তথ্য সম্পাদনা ও পুনরায় সংরক্ষণ করা যাবে', 'Candidate information can be edited and saved again')}</p>
              <p className="text-sm text-slate-400">{tr('একবার সেভ করা তালিকা দিয়ে একাধিক প্রার্থীর স্লিপ তৈরি করুন', 'Create slips for multiple candidates using one saved voter list')}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 md:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="text-xs text-slate-300 flex flex-col gap-2">{tr("প্রার্থীর নাম", "Candidate Name")}<input value={candName} onChange={e => setCandName(e.target.value)} placeholder="প্রার্থীর নাম লিখুন" className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm" /></label>
              <label className="text-xs text-slate-300 flex flex-col gap-2">{tr("পদবী / আসন", "Position / Seat")}<input value={candPos} onChange={e => setCandPos(e.target.value)} placeholder="পদবী / আসন লিখুন" className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm" /></label>
              <label className="text-xs text-slate-300 flex flex-col gap-2">{tr("প্রতীকের নাম", "Symbol Name")}<input value={symbolName} onChange={e => setSymbolName(e.target.value)} placeholder="প্রতীকের নাম লিখুন" className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm" /></label>
              <label className="text-xs text-slate-300 flex flex-col gap-2">{tr("উপরের স্লোগান", "Header Slogan")}<input value={sloganTop} onChange={e => setSloganTop(e.target.value)} placeholder="স্লোগান লিখুন" className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm" /></label>
              <label className="text-xs text-slate-300 flex flex-col gap-2">{tr("ভোট গ্রহণের তারিখ", "Election date")}<input type="date" value={electionDate} onChange={e => setElectionDate(e.target.value)} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm" /></label>
              <button onClick={async () => { const p = await window.api.pickImage(); if (p) setPhotoPath(p); }} className="px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-left truncate">{tr('প্রার্থীর ছবি নির্বাচন', 'Select candidate photo')}<br/><span className="text-xs text-emerald-300">{photoPath || tr('কোনো ছবি নির্বাচিত হয়নি', 'No photo selected')}</span></button>
              <button onClick={async () => { const p = await window.api.pickImage(); if (p) setSymbolPath(p); }} className="px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-left truncate">{tr('প্রতীকের ছবি নির্বাচন', 'Select symbol image')}<br/><span className="text-xs text-emerald-300">{symbolPath || tr('কোনো ছবি নির্বাচিত হয়নি', 'No image selected')}</span></button>
              <div className="sm:col-span-2 rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{tr('স্লিপ টেমপ্লেট ও লেয়ার ডিজাইন', 'Slip Template and Layer Designer')}</div>
                    <div className="text-xs text-slate-400 mt-1">{tr('PNG, JPG বা WEBP টেমপ্লেট দিন, তারপর ভোটার তথ্য, কেন্দ্র, এলাকা ও ওয়ার্ড বক্স টেনে বসান।', 'Upload PNG, JPG or WEBP, then drag and resize the voter, centre, area and ward boxes.')}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={async () => { const p = await window.api.pickImage(); if (p) setTemplatePath(p); }} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-emerald-200">
                      {templatePath ? tr('টেমপ্লেট বদলান', 'Change template') : tr('টেমপ্লেট আপলোড', 'Upload template')}
                    </button>
                    <button onClick={() => setTemplateLayout(DEFAULT_TEMPLATE_LAYOUT)} className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300">{tr('অবস্থান রিসেট', 'Reset positions')}</button>
                  </div>
                </div>
                {templatePath ? (
                  <div
                    ref={designRef}
                    className="relative mx-auto w-full max-w-3xl overflow-hidden rounded-lg border border-slate-600 bg-white touch-none select-none"
                    style={{ aspectRatio: designAspect, backgroundImage: `url("${localFileUrl(templatePath)}")`, backgroundPosition: 'center', backgroundSize: '100% 100%' }}
                    onPointerMove={handleDesignPointerMove}
                    onPointerUp={handleDesignPointerUp}
                    onPointerCancel={handleDesignPointerUp}
                  >
                    {([
                      ['voter', 'ভোটার তথ্য'],
                      ['center', 'ভোট কেন্দ্র'],
                      ['area', 'ভোটার এলাকা'],
                      ['ward', 'ওয়ার্ড নং'],
                      ['date', 'ভোট গ্রহণের তারিখ']
                    ] as [TemplateLayer, string][]).map(([layer, label]) => {
                      const box = templateLayout[layer];
                      return (
                        <div
                          key={layer}
                          onPointerDown={event => handleDesignPointerDown(event, layer)}
                          className={`absolute flex items-center justify-center overflow-hidden border-2 border-dashed text-center text-[clamp(7px,1.3vw,13px)] leading-tight cursor-move ${
                            layer === 'voter' ? 'border-sky-500 bg-white/80 text-slate-900' : 'border-emerald-600 bg-white/85 text-emerald-950'
                          }`}
                          style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }}
                        >
                          {layer === 'voter' ? <span className="whitespace-pre-line">{"০০০১  নাম: ভোটারের নাম\nপিতা: ...  ঠিকানা: ..."}</span> : label}
                          <button
                            type="button"
                            aria-label={tr('লেয়ার আকার ছোট-বড় করুন', 'Resize layer')}
                            onPointerDown={event => handleResizePointerDown(event, layer)}
                            className="absolute bottom-[-5px] right-[-5px] h-3 w-3 rounded-sm border border-white bg-sky-600 cursor-nwse-resize"
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-xs text-slate-500">
                    টেমপ্লেট আপলোড করলে এখানে টেনে-সরানোর ডিজাইনার দেখা যাবে।
                  </div>
                )}
                {templatePath && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {([
                      ['voter', tr('ভোটার তথ্য', 'Voter information')],
                      ['center', tr('ভোট কেন্দ্র', 'Polling centre')],
                      ['area', tr('ভোটার এলাকা', 'Voter area')],
                      ['ward', tr('ওয়ার্ড নং', 'Ward no')],
                      ['date', tr('ভোট গ্রহণের তারিখ', 'Election date')]
                    ] as [TemplateLayer, string][]).map(([layer, label]) => {
                      const box = templateLayout[layer];
                      const update = (field: 'w' | 'h', value: number) => setTemplateLayout(prev => ({
                        ...prev,
                        [layer]: {
                          ...prev[layer],
                          [field]: Math.max(1, Math.min(field === 'w' ? 100 - prev[layer].x : 100 - prev[layer].y, value))
                        }
                      }));
                      return (
                        <div key={layer} className="rounded-lg border border-slate-800 bg-slate-900 p-2">
                          <div className="mb-2 text-[11px] text-slate-300">{label}</div>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="text-[10px] text-slate-500">{tr('প্রস্থ', 'Width')}
                              <input type="number" min={1} max={100} value={Math.round(box.w)} onChange={e => update('w', Number(e.target.value))} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200" />
                            </label>
                            <label className="text-[10px] text-slate-500">{tr('উচ্চতা', 'Height')}
                              <input type="number" min={1} max={100} value={Math.round(box.h)} onChange={e => update('h', Number(e.target.value))} className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200" />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              <button onClick={handleSaveCandidate} className="sm:col-span-2 px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 font-semibold text-sm text-white">{editingCandidateId ? tr('পরিবর্তন সংরক্ষণ করুন', 'Save changes') : tr('প্রার্থী সেভ করুন', 'Save candidate')}</button>
              {editingCandidateId && <button onClick={() => { setEditingCandidateId(null); setCandName(''); setCandPos(''); setSymbolName(''); setSloganTop(''); setElectionDate(''); setPhotoPath(''); setSymbolPath(''); setTemplatePath(''); setTemplateLayout(DEFAULT_TEMPLATE_LAYOUT); }} className="sm:col-span-2 text-xs text-slate-400 hover:text-white">সম্পাদনা বাতিল</button>}
            </div>

            <div className="space-y-3">
              <div className="relative max-w-md">
                <Search size={15} className="absolute left-3 top-2.5 text-slate-500" />
                <input value={candidateSearch} onChange={e => setCandidateSearch(e.target.value)} placeholder={tr('প্রার্থী বা প্রতীক খুঁজুন...', 'Search candidate or symbol...')} className="w-full rounded-xl border border-slate-800 bg-slate-900 py-2 pl-9 pr-3 text-sm text-slate-200 outline-none focus:border-emerald-500" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {candidates.filter(c => `${c.name} ${c.position} ${c.symbol_name}`.toLowerCase().includes(candidateSearch.trim().toLowerCase())).map(c => (
                  <div key={c.id} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 hover:border-emerald-500/30 transition-colors">
                    <div className="flex items-start gap-3">
                      {c.photo_path ? (
                        <img src={localFileUrl(c.photo_path)} alt={c.name} className="h-14 w-14 shrink-0 rounded-xl object-cover border border-slate-700" />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-xl font-bold text-emerald-300">{c.name?.[0] || '?'}</div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-white">{c.name}</div>
                        <div className="mt-1 truncate text-xs text-slate-400">{c.position || tr('পদবী উল্লেখ নেই', 'Position not set')}</div>
                        <div className="mt-2 inline-flex rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-xs text-emerald-300">{c.symbol_name || tr('প্রতীক নেই', 'No symbol')}</div>
                      </div>
                    </div>
                    <div className="mt-4 flex justify-end gap-2">
                      <button onClick={() => startEditCandidate(c)} className="flex items-center gap-1.5 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300 hover:border-emerald-400/40"><Edit3 size={14} /> {tr('সম্পাদনা', 'Edit')}</button>
                      <button onClick={async () => { if (!window.confirm(tr(`${c.name} প্রার্থী প্রোফাইল ডিলেট করবেন?`, `Delete candidate profile ${c.name}?`))) return; await window.api.rpc('delete_candidate', { id: c.id }); await loadAll(); }} className="flex items-center gap-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 hover:border-rose-400/40"><Trash2 size={14} /> {tr('ডিলেট', 'Delete')}</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'generate' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold text-white">{tr("সিঙ্গেল ও ব্যাচ PDF জেনারেটর", "Single & Batch PDF Generator")}</h2>
                <p className="text-sm text-slate-400">একটি তালিকা অথবা একাধিক ওয়ার্ড/কেন্দ্র একসাথে সিলেক্ট করে ব্যাচ PDF তৈরি করুন</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300">
                <Grid2X2 size={14} /> {perPage}-Up Auto Grid
              </span>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              <div className="xl:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 md:p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('ভোটার তালিকা নির্বাচন', 'Select voter list')}<select value={selImport} onChange={e => selectImport(Number(e.target.value))} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                  <option value={0}>{tr('সিঙ্গেল তালিকা নির্বাচন করুন...', 'Select a voter list...')}</option>
                  {imports.map(i => <option key={i.id} value={i.id}>{i.district} / {i.upazila} / {i.union_name} - ওয়ার্ড {i.ward} ({i.polling_center || i.voter_area}) [{i.gender === 'male' ? 'পুরুষ' : 'মহিলা'}]</option>)}
                </select></label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('প্রার্থী নির্বাচন', 'Select candidate')}<select value={selCandidate} onChange={e => setSelCandidate(Number(e.target.value))} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                  <option value={0}>{tr('প্রার্থী নির্বাচন করুন...', 'Select a candidate...')}</option>
                  {candidates.map(c => <option key={c.id} value={c.id}>{c.name} ({c.symbol_name})</option>)}
                </select></label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('প্রতি পৃষ্ঠায় স্লিপ সংখ্যা', 'Slips per page')}<select value={perPage} onChange={e => setPerPage(Number(e.target.value))} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                  {[1, 2, 4, 6, 8, 10].map(n => <option key={n} value={n}>{tr(`প্রতি পেজে ${n}টি স্লিপ (অটো অ্যাডজাস্ট)`, `${n} slips per page (auto-fit)`)}</option>)}
                </select></label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('প্রিন্ট অর্ডার / কাটিং মোড', 'Print order / cutting mode')}<select value={printMode} onChange={e => setPrintMode(e.target.value as 'normal' | 'cut_stack')} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                  <option value="normal">{tr('Normal / Row-wise', 'Normal / Row-wise')}</option>
                  <option value="cut_stack">{tr('Cut & Stack / Bundle-wise', 'Cut & Stack / Bundle-wise')}</option>
                </select></label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('পেপার সাইজ', 'Paper Size')}<select value={pageSize} onChange={e => setPageSize(e.target.value)} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                  <option value="A4">{tr('A4 পেজ', 'A4')}</option>
                  <option value="LEGAL">{tr('Legal পেজ', 'Legal')}</option>
                  <option value="LETTER">{tr('Letter পেজ', 'Letter')}</option>
                </select></label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('পেজ অভিমুখ', 'Page Orientation')}<select value={orientation} onChange={e => setOrientation(e.target.value as any)} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                  <option value="auto">{tr('স্বয়ংক্রিয় (টেমপ্লেট অনুযায়ী)', 'Auto (template-based)')}</option>
                  <option value="portrait">{tr('পোর্ট্রেট', 'Portrait')}</option>
                  <option value="landscape">{tr('ল্যান্ডস্কেপ', 'Landscape')}</option>
                </select></label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('পৃষ্ঠার মার্জিন (mm)', 'Page margin (mm)')}<input type="number" min={0} max={25} step={0.5} value={marginMm} onChange={e=>setMarginMm(Math.max(0,Math.min(25,Number(e.target.value))))} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm" /></label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('স্লিপের মধ্যবর্তী ফাঁকা (mm)', 'Gap between slips (mm)')}<input type="number" min={0} max={15} step={0.5} value={gapMm} onChange={e=>setGapMm(Math.max(0,Math.min(15,Number(e.target.value))))} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm" /></label>
                <SuggestionInput label={tr('ভোট কেন্দ্র (সিঙ্গেল PDF)', 'Polling centre (single PDF)')} listId="center-options" value={centerOverride} options={geoOptions.center} onChange={setCenterOverride} placeholder={tr('কেন্দ্র নির্বাচন বা লিখুন', 'Choose or enter polling centre')} />
                <SuggestionInput label={tr('ভোটার এলাকা (সিঙ্গেল PDF)', 'Voter area (single PDF)')} listId="area-options" value={areaOverride} options={geoOptions.area} onChange={setAreaOverride} placeholder={tr('এলাকা নির্বাচন বা লিখুন', 'Choose or enter voter area')} />
                <SuggestionInput label={tr('ওয়ার্ড নং (সিঙ্গেল PDF)', 'Ward no (single PDF)')} listId="ward-options" value={wardOverride} options={geoOptions.ward} onChange={setWardOverride} placeholder={tr('ওয়ার্ড নির্বাচন বা লিখুন', 'Choose or enter ward')} />
                <div className="md:col-span-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-3 text-xs text-emerald-200">
                  সিঙ্গেল PDF-তে কেন্দ্র, ভোটার এলাকা ও ওয়ার্ড সম্পাদনা করা যাবে। ব্যাচ PDF-তে প্রতিটি তালিকার নিজস্ব সংরক্ষিত তথ্য ব্যবহার হবে।
                </div>

                <button disabled={busy} onClick={handleGenerate} className="px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 font-bold text-sm text-white disabled:opacity-50">
                  {tr('সিঙ্গেল PDF তৈরি করুন', 'Create single PDF')}
                </button>
                <button disabled={busy} onClick={handleBatchGenerate} className="px-4 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 font-bold text-sm text-white disabled:opacity-50">
                  {tr(`ব্যাচ PDF (${batchIds.length}টি সিলেক্টেড)`, `Batch PDF (${batchIds.length} selected)`)}
                </button>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 flex flex-col justify-between">
                <div>
                  <div className="text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-3">লাইভ পেজ ও স্লিপ প্রিভিউ</div>
                  <div
                    style={{
                      padding: `${Math.max(2, marginMm / 2)}px`,
                      gap: `${Math.max(1, gapMm / 2)}px`,
                      aspectRatio: `${previewGrid.pageW} / ${previewGrid.pageH}`,
                      gridTemplateColumns: `repeat(${previewGrid.cols}, minmax(0, 1fr))`,
                      gridTemplateRows: `repeat(${previewGrid.rows}, minmax(0, 1fr))`
                    }}
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 grid"
                  >
                    {Array.from({ length: perPage }).map((_, i) => (
                      <div key={i} className="rounded-md border border-emerald-500/30 bg-emerald-500/10" />
                    ))}
                  </div>
                  {selectedCandObj?.template_path ? (
                    <div
                      className="relative mt-3 w-full overflow-hidden rounded-lg border border-slate-700 bg-white"
                      style={{
                        aspectRatio: selectedTemplateAspect || 1.5,
                        backgroundImage: `url("${localFileUrl(selectedCandObj.template_path)}")`,
                        backgroundPosition: 'center',
                        backgroundSize: '100% 100%'
                      }}
                    >
                      {([
                        ['voter', '০০০১  নাম: ভোটারের নাম\nপিতা: ...'],
                        ['center', `ভোট কেন্দ্র: ${centerOverride || '—'}`],
                        ['area', `ভোটার এলাকা: ${areaOverride || '—'}`],
                        ['ward', `ওয়ার্ড নং: ${wardOverride || '—'}`],
                        ['date', `ভোট গ্রহণের তারিখ: ${formatBengaliDate(selectedCandObj?.election_date || '') || '—'}`]
                      ] as [TemplateLayer, string][]).map(([layer, text]) => {
                        const box = selectedTemplateLayout[layer];
                        return (
                          <div key={layer} className={`absolute overflow-hidden border border-dashed border-emerald-600 bg-white/80 text-[clamp(5px,0.8vw,9px)] leading-tight text-slate-900 ${layer === 'voter' ? 'whitespace-pre-line' : ''}`} style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }}>
                            {text}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-3 rounded-lg bg-white text-slate-900 border border-slate-700 p-3 min-h-28">
                      <div className="text-[9px] text-slate-500 border-b border-slate-200 pb-1">ভোটার স্লিপ নমুনা · লাইভ প্রিভিউ</div>
                      <div className="font-bold text-sm mt-2">{selectedCandObj?.name || 'প্রার্থীর নাম'}</div>
                      <div className="text-[10px]">{selectedCandObj?.position || 'পদবী'} · {selectedCandObj?.symbol_name || 'নির্বাচনী প্রতীক'}</div>
                      <div className="border-t border-slate-200 mt-2 pt-1 text-[9px]">{selectedImpObj ? `${selectedImpObj.district} / ${selectedImpObj.upazila} / ${selectedImpObj.union_name} · ওয়ার্ড ${selectedImpObj.ward}` : 'জেলা / উপজেলা / ইউনিয়ন / ওয়ার্ড'}</div>
                      <div className="text-[9px]">{centerOverride || 'ভোট কেন্দ্র'} · {areaOverride || 'ভোটার এলাকা'}</div>
                      <div className="text-[9px]">{wardOverride ? `ওয়ার্ড নং: ${wardOverride}` : 'ওয়ার্ড নং'} · {selectedCandObj?.election_date ? `ভোট গ্রহণের তারিখ: ${formatBengaliDate(selectedCandObj.election_date)}` : 'ভোট গ্রহণের তারিখ'}</div>
                      <div className="mt-2 border border-dashed border-slate-400 p-2 text-[9px]">মূল ভোটার তথ্যের ক্রপ এই অংশে থাকবে</div>
                    </div>
                  )}
                </div>
                <div className="mt-4 text-xs text-slate-400 space-y-1">
                  <div>প্রার্থী: <span className="text-slate-200">{selectedCandObj?.name || '—'}</span></div>
                  <div>তালিকা: <span className="text-slate-200">{selectedImpObj ? `${selectedImpObj.district} / ${selectedImpObj.upazila} / ${selectedImpObj.union_name} W${selectedImpObj.ward}` : '—'}</span></div>
                </div>
              </div>
            </div>

            {/* Multi-select Batch Queue */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="text-sm font-semibold text-white">ব্যাচ এক্সপোর্টের জন্য তালিকা নির্বাচন করুন</div>
                <button
                  onClick={() => setBatchIds(batchIds.length === imports.length ? [] : imports.map(i => i.id))}
                  className="text-xs text-emerald-400 hover:underline"
                >
                  {batchIds.length === imports.length ? 'সব আনসিলেক্ট' : 'সব সিলেক্ট'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-52 overflow-y-auto">
                {imports.map(imp => {
                  const checked = batchIds.includes(imp.id);
                  return (
                    <button
                      key={imp.id}
                      onClick={() => toggleBatch(imp.id)}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left text-xs transition ${
                        checked ? 'bg-amber-500/15 border-amber-500/40 text-amber-200' : 'bg-slate-950 border-slate-800 text-slate-300'
                      }`}
                    >
                      {checked ? <CheckSquare size={15} className="text-amber-400 shrink-0" /> : <Square size={15} className="text-slate-500 shrink-0" />}
                      <span className="truncate">{imp.district} / {imp.upazila} / {imp.union_name} · W{imp.ward} · {imp.polling_center || imp.voter_area} ({imp.gender === 'male' ? 'পুরুষ' : 'মহিলা'})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        {tab === 'settings' && (
          <div className="max-w-5xl space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-white">{tr('সেটিংস ও ব্যাকআপ', 'Settings & Backup')}</h2>
              <p className="text-sm text-slate-400">{tr('বাংলা ফন্ট, PDF মান ও পৃষ্ঠার ডিফল্ট বিন্যাস নিয়ন্ত্রণ করুন।', 'Configure Bengali font, PDF quality and default page layout.')}</p>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                <div className="text-sm font-semibold text-emerald-300">{tr('বাংলা ফন্ট', 'Bengali font')}</div>
                <div className="mt-1 text-sm text-slate-200">Noto Sans Bengali · UTF-8 · MuPDF/HarfBuzz shaping</div>
                <div className="mt-1 text-xs text-slate-400">{tr('ফন্ট ও shaping engine অ্যাপের সঙ্গে বান্ডেল করা; Windows ও Linux উভয় পরিবেশে একই বাংলা আউটপুট তৈরি হবে।', 'Bundled font and shaping engine provide the same Bengali output on Windows and Linux.')}</div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('PDF মান', 'PDF quality')}
                  <select value={qualityDpi} onChange={e => setQualityDpi(Number(e.target.value))} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                    {[75, 100, 150, 200, 300].map(dpi => (
                      <option key={dpi} value={dpi}>
                        {dpi} DPI{dpi === 75 ? ' · fastest' : dpi === 200 ? ' · balanced' : dpi === 300 ? ' · highest detail' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('ডিফল্ট পৃষ্ঠা সাইজ', 'Default page size')}
                  <select value={pageSize} onChange={e => setPageSize(e.target.value)} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                    <option value="A4">A4</option><option value="LEGAL">Legal</option><option value="LETTER">Letter</option>
                  </select>
                </label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('ডিফল্ট পৃষ্ঠা অভিমুখ', 'Default orientation')}
                  <select value={orientation} onChange={e => setOrientation(e.target.value as 'auto' | 'portrait' | 'landscape')} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                    <option value="auto">{tr('স্বয়ংক্রিয়', 'Auto')}</option><option value="portrait">{tr('পোর্ট্রেট', 'Portrait')}</option><option value="landscape">{tr('ল্যান্ডস্কেপ', 'Landscape')}</option>
                  </select>
                </label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('প্রতি পৃষ্ঠায় ডিফল্ট স্লিপ', 'Default slips per page')}
                  <select value={perPage} onChange={e => setPerPage(Number(e.target.value))} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                    {[1, 2, 4, 6, 8, 10].map(count => <option key={count} value={count}>{count}</option>)}
                  </select>
                </label>
                <label className="text-xs text-slate-300 flex flex-col gap-2">{tr('ডিফল্ট প্রিন্ট অর্ডার', 'Default print order')}
                  <select value={printMode} onChange={e => setPrintMode(e.target.value as 'normal' | 'cut_stack')} className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm">
                    <option value="normal">{tr('Normal / Row-wise', 'Normal / Row-wise')}</option>
                    <option value="cut_stack">{tr('Cut & Stack / Bundle-wise', 'Cut & Stack / Bundle-wise')}</option>
                  </select>
                </label>
              </div>
              <p className="text-xs text-slate-400">{tr('দ্রুত ব্যবহারের জন্য ২০০ DPI ডিফল্ট। সর্বোচ্চ মানের জন্য ৩০০ DPI বেছে নিন; এতে PDF তৈরি বেশি সময় ও মেমোরি নিতে পারে।', '200 DPI is the speed-balanced default. Choose 300 DPI for maximum detail; it can take longer and use more memory.')}</p>
              <button onClick={handleSaveSettings} className="rounded-xl bg-emerald-700 hover:bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white">{tr('সেটিংস সংরক্ষণ', 'Save settings')}</button>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <div className="mb-2 text-sm font-semibold text-white">{tr('ডাটাবেস ব্যাকআপ ও Restore', 'Database backup & restore')}</div>
              <p className="mb-4 text-xs text-slate-400">{tr('ব্যাকআপে ভোটার তালিকা, ক্রমিক, প্রার্থী ও সেটিংস থাকবে। মূল PDF ফাইলগুলো তাদের সংরক্ষণ ফোল্ডারে আলাদাভাবে ব্যাকআপ করুন।', 'The backup includes voter lists, serials, candidates and settings. Back up original PDFs in their storage folder separately.')}</p>
              <div className="flex flex-wrap gap-3">
                <button onClick={handleDatabaseBackup} className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-sm text-sky-200 hover:bg-sky-500/20">{tr('ব্যাকআপ তৈরি করুন', 'Create backup')}</button>
                <button onClick={handleDatabaseRestore} className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200 hover:bg-amber-500/20">{tr('ব্যাকআপ Restore করুন', 'Restore backup')}</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
