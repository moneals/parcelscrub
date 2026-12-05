import { useState, type FormEvent } from 'react';
import { Button, Field, Input, makeStyles, mergeClasses } from '@fluentui/react-components';
import { SearchRegular } from '@fluentui/react-icons';
import { searchQuerySchema } from '@shared/schemas/validation.js';
import { useHeroButtonStyles } from './buttonStyles';

const useStyles = makeStyles({
  form: { display: 'flex', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap', width: '100%' },
  field: { flex: '1 1 320px', minWidth: 0 },
  input: { width: '100%' },
  onDark: {
    '& .fui-Field__validationMessage': { color: '#FFE2A8' },
    '& .fui-Field__hint': { color: 'rgba(255,255,255,0.8)' },
  },
});

export const SEARCH_PLACEHOLDER = 'Address, BIN, or violation # (e.g. 1418 Bedford Ave · 3031427 · 35912345X)';

interface Props {
  initialQuery?: string;
  onSearch: (q: string) => void;
  onDark?: boolean;
  busy?: boolean;
}

export function SearchBox({ initialQuery = '', onSearch, onDark, busy }: Props) {
  const s = useStyles();
  const hero = useHeroButtonStyles();
  const [q, setQ] = useState(initialQuery);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = searchQuerySchema.safeParse({ q });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter an address, BIN, or violation number');
      return;
    }
    setError(null);
    onSearch(parsed.data.q);
  };

  return (
    <form className={s.form} role="search" onSubmit={submit} noValidate>
      <Field
        className={mergeClasses(s.field, onDark && s.onDark)}
        validationState={error ? 'warning' : 'none'}
        validationMessage={error ?? undefined}
        aria-label="Search records"
      >
        <Input
          className={s.input}
          size="large"
          type="search"
          value={q}
          placeholder={SEARCH_PLACEHOLDER}
          contentBefore={<SearchRegular />}
          onChange={(_, d) => {
            setQ(d.value);
            if (error) setError(null);
          }}
          aria-label="Search records"
        />
      </Field>
      <Button
        type="submit"
        appearance="primary"
        size="large"
        icon={<SearchRegular />}
        disabled={busy}
        className={onDark ? hero.accent : undefined}
      >
        Search records
      </Button>
    </form>
  );
}
