import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Minus, ArrowLeft, ArrowRight, ImagePlus } from 'lucide-react';
import { ALCOHOL_TYPES } from '../utils';
import { useLang } from '../context/LangContext';
import { compressImage } from '../lib/compressImage';
import api from '../api';

const EMPTY_INGREDIENT = { name: '', amount: '', unit: 'ml' };

export default function UploadStory({ onClose, onUploaded }) {
  const { t, isRTL } = useLang();
  const local = (he, en) => isRTL ? he : en;
  const units = { ml:'מ״ל', cl:'ס״ל', oz:'אונקיה', dash:'טיפה', tsp:'כפית', tbsp:'כף', piece:'יחידה', leaves:'עלים', cup:'כוס' };
  const spirits = { vodka:'וודקה', gin:'ג׳ין', rum:'רום', tequila:'טקילה', whiskey:'ויסקי', whisky:'ויסקי', brandy:'ברנדי', wine:'יין', beer:'בירה', champagne:'שמפניה', aperol:'אפרול', other:'אחר', non_alcoholic:'ללא אלכוהול', liqueur:'ליקר' };
  const scroll = useRef(null);
  const submitting = useRef(false);
  const [step, setStep] = useState(1);
  const [image, setImage] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [form, setForm] = useState({
    cocktail_name: '',
    description: '',
    alcohol_types: [],
    ingredients: [{ ...EMPTY_INGREDIENT }],
    instructions: [''],
    food_pairing: '',
    difficulty: 'medium',
    prep_time: '5',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!image) return;
    const url = URL.createObjectURL(image);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [step]);

  const go = (next) => { setError(''); setStep(next); };
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  const toggleAlcohol = (key) => {
    setForm(f => ({
      ...f,
      alcohol_types: f.alcohol_types.includes(key)
        ? f.alcohol_types.filter(a => a !== key)
        : [...f.alcohol_types, key],
    }));
  };

  const setIngredient = (i, k, v) => {
    setForm(f => {
      const arr = [...f.ingredients];
      arr[i] = { ...arr[i], [k]: v };
      return { ...f, ingredients: arr };
    });
  };

  const addIngredient = () => setForm(f => ({ ...f, ingredients: [...f.ingredients, { ...EMPTY_INGREDIENT }] }));
  const removeIngredient = (i) => setForm(f => ({ ...f, ingredients: f.ingredients.filter((_, idx) => idx !== i) }));

  const setInstruction = (i, v) => {
    setForm(f => {
      const arr = [...f.instructions];
      arr[i] = v;
      return { ...f, instructions: arr };
    });
  };
  const addInstruction = () => setForm(f => ({ ...f, instructions: [...f.instructions, ''] }));
  const removeInstruction = (i) => setForm(f => ({ ...f, instructions: f.instructions.filter((_, idx) => idx !== i) }));

  const handleImage = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.type && !file.type.startsWith('image/')) {
        setError(local('בחרו קובץ תמונה.', 'Choose an image file.'));
        return;
      }
      setError('');
      setImage(file);
      e.target.value = '';
    }
  };

  const validateDetails = () => {
    if (!form.cocktail_name.trim()) return local('יש להזין שם לקוקטייל.', 'Enter a cocktail name.');
    if (!form.alcohol_types.length) return local('יש לבחור לפחות סוג משקה אחד.', 'Choose at least one drink type.');
    if (!/^\d+$/.test(form.prep_time) || Number(form.prep_time) < 1 || Number(form.prep_time) > 60) return local('זמן ההכנה צריך להיות 1–60 דקות.', 'Use a prep time of 1–60 minutes.');
    return '';
  };
  const validateRecipe = () => {
    if (form.ingredients.some(i => !i.name.trim())) return local('יש למלא את שמות כל המרכיבים או להסיר שורות ריקות.', 'Name every ingredient or remove blank rows.');
    if (form.instructions.some(i => !i.trim())) return local('יש למלא כל שלב הכנה או להסיר שלבים ריקים.', 'Fill in every instruction or remove blank steps.');
    return '';
  };
  const advance = (next, validate) => {
    const issue = validate?.();
    if (issue) return setError(issue);
    go(next);
  };

  const handleSubmit = async () => {
    if (submitting.current) return;
    const detailsIssue = validateDetails();
    const recipeIssue = validateRecipe();
    if (detailsIssue || recipeIssue) {
      setStep(detailsIssue ? 2 : 3);
      return setError(detailsIssue || recipeIssue);
    }
    submitting.current = true;
    setLoading(true);
    setError('');
    try {
      const fd = new FormData();
      if (image) {
        // Compress in-browser so any phone photo fits the DB storage limit.
        const compressed = await compressImage(image);
        fd.append('image', compressed);
      }
      fd.append('cocktail_name', form.cocktail_name.trim());
      fd.append('description', form.description);
      fd.append('alcohol_types', JSON.stringify(form.alcohol_types));
      fd.append('ingredients', JSON.stringify(form.ingredients));
      fd.append('instructions', JSON.stringify(form.instructions));
      fd.append('food_pairing', form.food_pairing);
      fd.append('difficulty', form.difficulty);
      fd.append('prep_time', form.prep_time);

      await api.post('/stories', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      onUploaded?.();
      onClose();
    } catch {
      setError(local('לא הצלחנו לפרסם. הפרטים נשמרו במסך הזה, ואפשר לנסות שוב.', 'Couldn’t publish. Your draft is still here; try again.'));
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  const titles = [local('תמונה', 'Photo'), local('פרטי הקוקטייל', 'Cocktail details'), local('המתכון', 'Recipe'), local('תצוגה מקדימה', 'Preview')];
  const Back = isRTL ? ArrowRight : ArrowLeft;
  const photo = (
    <label className="block cursor-pointer overflow-hidden rounded-2xl bg-white/5">
      <div className="aspect-square flex items-center justify-center">
        {imagePreview ? <img src={imagePreview} alt={local('תמונת הקוקטייל', 'Cocktail photo')} className="h-full w-full object-contain" />
          : <span className="flex flex-col items-center gap-3 text-white/70"><ImagePlus size={38} />{local('בחירת תמונה מהגלריה', 'Choose a photo')}</span>}
      </div>
      {imagePreview && <span className="block text-center py-3 text-purple-300">{local('החלפת תמונה', 'Change photo')}</span>}
      <input type="file" accept="image/*" className="sr-only" aria-label={local('בחירת תמונה', 'Choose photo')} onChange={handleImage} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[100] bg-[#0e0e1a]" role="dialog" aria-modal="true" aria-labelledby="upload-title" dir={isRTL ? 'rtl' : 'ltr'}>
      <div className="mx-auto flex h-full w-full max-w-[480px] flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
          <button type="button" disabled={loading} onClick={() => step === 1 ? onClose() : go(step - 1)}
                  aria-label={step === 1 ? local('סגירה', 'Close') : t('back')} className="p-2 text-white/80">
            {step === 1 ? <X size={22} /> : <Back size={22} />}
          </button>
          <h2 id="upload-title" className="font-bold text-white">{titles[step - 1]}</h2>
          <span className="text-sm text-white/60" dir="ltr">{step}/4</span>
        </header>

        <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto">
          {step === 1 && <div className="p-5 space-y-4">
            {photo}
            {imagePreview && <button type="button" className="text-sm text-white/60" onClick={() => { setImage(null); setImagePreview(null); }}>{local('הסרת תמונה', 'Remove photo')}</button>}
            <p className="text-sm text-white/60">{local('אפשר לפרסם גם בלי תמונה.', 'You can post without a photo.')}</p>
          </div>}
          {step === 2 && (
            <div className="p-5 space-y-4 fade-in">
              {imagePreview && <img src={imagePreview} className="h-20 w-20 rounded-lg object-cover" alt="" />}
              <input type="text" placeholder={t('cocktailName')} value={form.cocktail_name} onChange={set('cocktail_name')} />
              <textarea placeholder={t('description')} value={form.description} onChange={set('description')} rows={2} style={{ resize: 'none' }} />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-white/40 mb-1 block">{t('difficulty')}</label>
                  <select
                    value={form.difficulty}
                    onChange={set('difficulty')}
                    className="w-full px-3 py-2 rounded-xl text-sm text-white"
                    style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}
                  >
                    <option value="easy">{t('easy')}</option>
                    <option value="medium">{t('medium')}</option>
                    <option value="hard">{t('hard')}</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-white/40 mb-1 block">{t('prepTime')}</label>
                  <input type="number" min="1" max="60" value={form.prep_time} onChange={set('prep_time')} />
                </div>
              </div>

              <div>
                <label className="text-xs text-white/40 mb-2 block">{t('alcoholTypes')}</label>
                <div className="flex flex-wrap gap-2">
                  {ALCOHOL_TYPES.map(a => (
                    <button
                      key={a.key}
                      type="button"
                      onClick={() => toggleAlcohol(a.key)}
                      aria-pressed={form.alcohol_types.includes(a.key)}
                      className="text-xs px-3 py-1.5 rounded-full font-medium transition-all"
                      style={form.alcohol_types.includes(a.key)
                        ? { background: `${a.color}33`, color: a.color, border: `1px solid ${a.color}66` }
                        : { background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.4)', border: '1px solid rgba(255,255,255,0.08)' }
                      }
                    >
                      {a.emoji} {isRTL ? (spirits[a.key] || a.label) : a.label}
                    </button>
                  ))}
                </div>
              </div>

            </div>
          )}

          {/* Step 3: Ingredients & instructions */}
          {step === 3 && (
            <div className="p-5 space-y-5 fade-in">
              <p className="text-white/40 text-sm">{t('stepRecipe')}</p>

              {/* Ingredients */}
              <div>
                <label className="text-sm font-semibold text-purple-400 mb-3 block">{t('ingredients')}</label>
                <div className="space-y-2">
                  {form.ingredients.map((ing, i) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input type="text" placeholder={t('ingredient')} value={ing.name}
                             onChange={e => setIngredient(i, 'name', e.target.value)}
                             style={{ flex: 2 }} />
                      <input type="text" placeholder={local('כמות', 'Amount')} aria-label={local('כמות', 'Amount')} value={ing.amount}
                             onChange={e => setIngredient(i, 'amount', e.target.value)}
                             style={{ flex: 1, minWidth: 0 }} />
                      <select value={ing.unit} onChange={e => setIngredient(i, 'unit', e.target.value)}
                              className="px-2 py-2 rounded-xl text-sm text-white"
                              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', flex: 1, minWidth: 0 }}>
                        {['ml','cl','oz','dash','tsp','tbsp','piece','leaves','cup'].map(u => (
                          <option key={u} value={u}>{isRTL ? units[u] : u}</option>
                        ))}
                      </select>
                      {form.ingredients.length > 1 && (
                        <button onClick={() => removeIngredient(i)} className="text-white/30 hover:text-red-400 flex-shrink-0">
                          <Minus size={18} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <button onClick={addIngredient}
                        className="mt-2 flex items-center gap-1 text-xs text-purple-400 hover:text-purple-300">
                  <Plus size={14} /> {t('addIngredient')}
                </button>
              </div>

              {/* Instructions */}
              <div>
                <label className="text-sm font-semibold text-pink-400 mb-3 block">{t('instructions')}</label>
                <div className="space-y-2">
                  {form.instructions.map((instrStep, i) => (
                    <div key={i} className="flex gap-2 items-start">
                      <span className="text-purple-400 font-bold text-sm mt-2.5 w-5 flex-shrink-0">{i+1}.</span>
                      <textarea
                        placeholder={`${t('step')} ${i+1}...`}
                        value={instrStep}
                        onChange={e => setInstruction(i, e.target.value)}
                        rows={2}
                        style={{ resize: 'none', flex: 1 }}
                      />
                      {form.instructions.length > 1 && (
                        <button onClick={() => removeInstruction(i)} className="text-white/30 hover:text-red-400 mt-2">
                          <Minus size={18} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <button onClick={addInstruction}
                        className="mt-2 flex items-center gap-1 text-xs text-pink-400 hover:text-pink-300">
                  <Plus size={14} /> {t('addStep')}
                </button>
              </div>

            </div>
          )}

          {/* Step 3: Food pairing + publish */}
          {step === 4 && (
            <div className="p-5 space-y-4 fade-in">
              {imagePreview && <img src={imagePreview} alt="" className="max-h-[42vh] w-full rounded-2xl bg-black/40 object-contain" />}

              <div>
                <label className="text-sm font-semibold text-amber-400 mb-1 block">{t('foodPairing')}</label>
                <textarea
                  placeholder={t('foodPairingPlaceholder')}
                  value={form.food_pairing}
                  onChange={set('food_pairing')}
                  rows={3}
                  style={{ resize: 'none' }}
                />
              </div>

              {/* Summary */}
              <div className="rounded-2xl p-4 space-y-2"
                   style={{ background: 'rgba(139,92,246,0.08)', border: '1px solid rgba(139,92,246,0.2)' }}>
                <p className="font-bold text-white">{form.cocktail_name}</p>
                {form.description && <p className="text-sm text-white/70 whitespace-pre-line">{form.description}</p>}
                <p className="text-white/60 text-sm">{form.alcohol_types.map(key => isRTL ? (spirits[key] || ALCOHOL_TYPES.find(a => a.key === key)?.label || key) : (ALCOHOL_TYPES.find(a => a.key === key)?.label || key)).join(', ')} · {t(form.difficulty)} · {form.prep_time} {t('minutes')}</p>
                <ul className="list-disc ps-5 text-sm text-white/70">{form.ingredients.map((ingredient, i) => <li key={i}>{ingredient.name}{ingredient.amount && ` · ${ingredient.amount} ${isRTL ? units[ingredient.unit] : ingredient.unit}`}</li>)}</ul>
                <ol className="list-decimal ps-5 text-sm text-white/70">{form.instructions.map((instruction, i) => <li key={i}>{instruction}</li>)}</ol>
              </div>
              <div className="flex flex-wrap gap-4 text-sm text-purple-300">
                <button onClick={() => go(1)} disabled={loading}>{local('עריכת תמונה', 'Edit photo')}</button>
                <button onClick={() => go(2)} disabled={loading}>{local('עריכת פרטים', 'Edit details')}</button>
                <button onClick={() => go(3)} disabled={loading}>{local('עריכת מתכון', 'Edit recipe')}</button>
              </div>
            </div>
          )}
        </div>
        <footer className="shrink-0 border-t border-white/10 px-4 pt-3" style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
          {error && <p role="alert" className="mb-3 rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
          <button type="button" disabled={loading} className="btn-primary w-full rounded-2xl py-3 disabled:opacity-60"
                  onClick={step === 4 ? handleSubmit : () => advance(step + 1, step === 2 ? validateDetails : step === 3 ? validateRecipe : undefined)}>
            {step === 4 ? (loading ? t('posting') : local('פרסום הקוקטייל', 'Publish cocktail')) : step === 1 && !image ? local('המשך בלי תמונה', 'Continue without photo') : t('next')}
          </button>
        </footer>
      </div>
    </div>
  );
}
