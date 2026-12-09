import { useState, useEffect, useRef, type FC } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { StickyNote, X, Check } from 'lucide-react';

interface ScratchpadDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  value: string;
  onSave: (notes: string) => void | Promise<void>;
}

const ScratchpadEditor: FC<Omit<ScratchpadDrawerProps, 'isOpen'>> = ({
  onClose,
  title,
  subtitle,
  value,
  onSave
}) => {
  const [draft, setDraft] = useState(value);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const debounceRef = useRef<number | null>(null);
  const lastSavedRef = useRef(value);

  const flushSave = async (nextVal: string) => {
    if (nextVal === lastSavedRef.current) return;
    setSaveState('saving');
    try {
      await onSave(nextVal);
      lastSavedRef.current = nextVal;
      setSaveState('saved');
      window.setTimeout(() => setSaveState('idle'), 1500);
    } catch {
      setSaveState('idle');
    }
  };

  const handleChange = (nextVal: string) => {
    setDraft(nextVal);
    setSaveState('saving');
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      flushSave(nextVal);
    }, 650);
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const handleClose = () => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    flushSave(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[450] flex justify-end">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={handleClose}
        className="fixed inset-0 bg-slate-950/35 backdrop-blur-xs"
      />

      <motion.aside
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 28, stiffness: 280 }}
        className="relative z-10 w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col h-dvh"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-900/80 flex-shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-100/80 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400">
              <StickyNote className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900 dark:text-white truncate text-sm">{title}</h2>
              {subtitle && <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center space-x-2 flex-shrink-0">
            {saveState === 'saving' && (
              <span className="text-[11px] text-slate-400 font-medium">Saving...</span>
            )}
            {saveState === 'saved' && (
              <span className="inline-flex items-center gap-1 text-[11px] text-victory-green font-semibold">
                <Check className="w-3 h-3" />
                Saved
              </span>
            )}
            <button
              onClick={handleClose}
              className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
              aria-label="Close scratchpad"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-grow p-5 flex flex-col min-h-0">
          <textarea
            value={draft}
            onChange={(e) => handleChange(e.target.value)}
            onBlur={() => flushSave(draft)}
            placeholder="Jot down quick thoughts, meeting notes, links, or strategy ideas...&#10;&#10;Auto-saves as you type."
            className="w-full flex-grow resize-none bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-action-indigo focus:ring-2 focus:ring-action-indigo/15 custom-scrollbar font-sans"
          />
          <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
            <span>{draft.length} characters</span>
            <span>Auto-saves automatically</span>
          </div>
        </div>
      </motion.aside>
    </div>
  );
};

const ScratchpadDrawer: FC<ScratchpadDrawerProps> = ({ isOpen, ...props }) => {
  return (
    <AnimatePresence>
      {isOpen && <ScratchpadEditor key={props.title} {...props} />}
    </AnimatePresence>
  );
};

export default ScratchpadDrawer;
