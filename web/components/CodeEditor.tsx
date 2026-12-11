import { useEffect, useRef } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import type { Language } from '../../shared/types';

const LANG_EXT = { java, python, javascript: () => javascript() };
import { indentUnit } from '@codemirror/language';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';

export default function CodeEditor({ value, onChange, readOnly, language = 'java' }: { value: string; onChange?: (v: string) => void; readOnly?: boolean; language?: Language }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    view.current = new EditorView({
      doc: value,
      parent: host.current!,
      extensions: [
        basicSetup,
        LANG_EXT[language](),
        indentUnit.of(language === 'javascript' ? '  ' : '    '),
        keymap.of([indentWithTab]),
        EditorView.editable.of(!readOnly),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) cb.current?.(u.state.doc.toString());
        }),
      ],
    });
    return () => view.current?.destroy();
  }, [language]);

  // External value changes (e.g. reset to starter).
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  return <div className="editor" ref={host} />;
}
