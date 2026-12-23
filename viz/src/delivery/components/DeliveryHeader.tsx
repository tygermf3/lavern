/**
 * DeliveryHeader — Top bar for the delivery screen.
 * Logo, matter badge, back/skip navigation.
 */

import { useState } from 'react';
import { colors, fonts, radii, spacing } from '../../staffing/styles/tokens.js';
import { LavernIlluminated } from '../../components/LavernIlluminated.js';

interface Props {
  matterNumber?: string;
  matterTitle?: string;
  matterType?: string;
  jurisdiction?: string;
  onRename?: (nextTitle: string) => void;
  onBack: () => void;
  onSkip?: () => void;
}

export function DeliveryHeader({ matterNumber, matterTitle, matterType, jurisdiction, onRename, onBack, onSkip }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const displayName = matterTitle?.trim() || matterNumber || '';

  const commit = () => {
    const trimmed = draft.trim();
    setEditing(false);
    if (trimmed && trimmed !== displayName) {
      onRename?.(trimmed);
    }
  };
  return (
    <div style={styles.header}>
      <button
        onClick={onBack}
        style={styles.navBtn}
        onMouseEnter={e => { const b = e.currentTarget; b.style.backgroundColor = colors.text; b.style.color = '#fff'; }}
        onMouseLeave={e => { const b = e.currentTarget; b.style.backgroundColor = 'transparent'; b.style.color = colors.text; }}
      >{'\u2190'} Back</button>
      <div style={styles.center}>
        <div style={styles.logoType}><LavernIlluminated color={colors.textMuted} /></div>
        <h1 style={styles.title}>Lavern <span style={{ fontWeight: 500 }}>Delivery</span></h1>
        {(displayName || onRename) && (
          <div style={styles.matterBadge}>
            {editing ? (
              <input
                type="text"
                value={draft}
                autoFocus
                onChange={e => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={e => {
                  if (e.key === 'Enter') { e.preventDefault(); commit(); }
                  else if (e.key === 'Escape') { setEditing(false); }
                }}
                style={{
                  fontSize: 12,
                  fontFamily: fonts.sans,
                  color: colors.text,
                  backgroundColor: colors.bgCard,
                  border: `1px solid ${colors.accent}`,
                  borderRadius: radii.sm,
                  padding: '2px 8px',
                  minWidth: 220,
                  outline: 'none',
                }}
              />
            ) : (
              <>
                {matterNumber && matterNumber !== displayName && (
                  <span>{matterNumber} {'\u00B7'} </span>
                )}
                <span>{displayName}</span>
                {onRename && (
                  <button
                    type="button"
                    onClick={() => { setDraft(displayName); setEditing(true); }}
                    title="Edit matter name"
                    aria-label="Edit matter name"
                    style={{
                      marginLeft: 6,
                      padding: '1px 5px',
                      fontSize: 11,
                      border: `1px solid ${colors.border}`,
                      borderRadius: radii.sm,
                      backgroundColor: 'transparent',
                      color: colors.textMuted,
                      cursor: 'pointer',
                    }}
                  >
                    ✎
                  </button>
                )}
              </>
            )}
            {matterType ? ` \u00B7 ${matterType.replace(/_/g, ' ')}` : ''}
            {jurisdiction ? ` \u00B7 ${jurisdiction}` : ''}
          </div>
        )}
      </div>
      {onSkip ? (
        <button
          onClick={onSkip}
          style={styles.navBtn}
          onMouseEnter={e => { const b = e.currentTarget; b.style.backgroundColor = colors.text; b.style.color = '#fff'; }}
          onMouseLeave={e => { const b = e.currentTarget; b.style.backgroundColor = 'transparent'; b.style.color = colors.text; }}
        >Skip {'\u2192'}</button>
      ) : (
        <div style={{ width: 60 }} />
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.xl,
  },
  navBtn: {
    padding: '10px 16px',
    borderRadius: radii.sm,
    border: `1.5px solid ${colors.text}`,
    backgroundColor: 'transparent',
    color: colors.text,
    fontFamily: fonts.sans,
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: 1,
    textTransform: 'uppercase' as const,
    cursor: 'pointer',
    transition: 'background-color 0.25s ease, color 0.25s ease, border-color 0.25s ease',
  },
  center: { textAlign: 'center' as const, flex: 1, minWidth: 0, overflow: 'hidden' as const },
  logoType: {
    fontSize: 10,
    fontWeight: 600,
    fontFamily: fonts.sans,
    color: colors.textMuted,
    letterSpacing: 4,
    textTransform: 'uppercase' as const,
  },
  title: {
    fontSize: 'clamp(24px, 6vw, 36px)',
    fontWeight: 400,
    fontFamily: fonts.sans,
    color: colors.text,
    margin: '8px 0 0',
    letterSpacing: -0.5,
  },
  matterBadge: {
    fontSize: 12,
    fontFamily: fonts.sans,
    color: colors.textMuted,
    marginTop: 8,
    textTransform: 'capitalize' as const,
    overflow: 'hidden' as const,
    textOverflow: 'ellipsis' as const,
    whiteSpace: 'nowrap' as const,
  },
};
