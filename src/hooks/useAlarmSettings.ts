import { useCallback, useEffect, useState } from 'react';
import {
  clampAlarmVolume,
  isValidAlarmToneId,
  type AlarmToneId,
} from '../lib/alarmAudio';
import {
  isPermissionDeniedError,
  isSchemaMissingError,
  supabase,
} from '../lib/supabase';

export interface AppAlarmSettings {
  riderAlarmEnabled: boolean;
  riderAlarmToneId: AlarmToneId;
  riderAlarmLoop: boolean;
  riderAlarmVolume: number;
  shopAlarmEnabled: boolean;
  shopAlarmToneId: AlarmToneId;
  shopAlarmLoop: boolean;
  shopAlarmVolume: number;
  updatedAt?: string;
}

export const DEFAULT_ALARM_SETTINGS: AppAlarmSettings = {
  riderAlarmEnabled: true,
  riderAlarmToneId: 'garden_chime',
  riderAlarmLoop: true,
  riderAlarmVolume: 0.85,
  shopAlarmEnabled: true,
  shopAlarmToneId: 'bazaar_bell',
  shopAlarmLoop: true,
  shopAlarmVolume: 0.85,
};

const STORAGE_KEY = 'sobjiwala_alarm_settings_v1';

export const SUPABASE_ALARM_SETTINGS_SQL = `-- সবজিওয়ালা (Sobjiwala) — Central Alarm & Sound Settings SQL
create table if not exists public.app_alarm_settings (
  id text primary key default 'default' check (id = 'default'),
  rider_alarm_enabled boolean not null default true,
  rider_alarm_tone_id text not null default 'garden_chime' check (
    rider_alarm_tone_id in ('garden_chime','morning_marimba','bazaar_bell','soft_arp','market_pulse','gentle_gong')
  ),
  rider_alarm_loop boolean not null default true,
  rider_alarm_volume numeric(3, 2) not null default 0.85 check (rider_alarm_volume >= 0.10 and rider_alarm_volume <= 1.00),
  shop_alarm_enabled boolean not null default true,
  shop_alarm_tone_id text not null default 'bazaar_bell' check (
    shop_alarm_tone_id in ('garden_chime','morning_marimba','bazaar_bell','soft_arp','market_pulse','gentle_gong')
  ),
  shop_alarm_loop boolean not null default true,
  shop_alarm_volume numeric(3, 2) not null default 0.85 check (shop_alarm_volume >= 0.10 and shop_alarm_volume <= 1.00),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.app_alarm_settings (id) values ('default') on conflict (id) do nothing;

alter table public.app_alarm_settings enable row level security;

drop policy if exists "app_alarm_settings_select_authenticated" on public.app_alarm_settings;
create policy "app_alarm_settings_select_authenticated" on public.app_alarm_settings
  for select to authenticated using (true);

drop policy if exists "app_alarm_settings_insert_admin" on public.app_alarm_settings;
create policy "app_alarm_settings_insert_admin" on public.app_alarm_settings
  for insert to authenticated with check (public.is_admin());

drop policy if exists "app_alarm_settings_update_admin" on public.app_alarm_settings;
create policy "app_alarm_settings_update_admin" on public.app_alarm_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "app_alarm_settings_delete_admin" on public.app_alarm_settings;
create policy "app_alarm_settings_delete_admin" on public.app_alarm_settings
  for delete to authenticated using (public.is_admin());

grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on table public.app_alarm_settings to authenticated, service_role;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'app_alarm_settings'
  ) then
    alter publication supabase_realtime add table public.app_alarm_settings;
  end if;
end $$;`;

export function mapAlarmSettingsRow(row: Record<string, unknown>): AppAlarmSettings {
  return {
    riderAlarmEnabled:
      typeof row.rider_alarm_enabled === 'boolean'
        ? row.rider_alarm_enabled
        : DEFAULT_ALARM_SETTINGS.riderAlarmEnabled,
    riderAlarmToneId: isValidAlarmToneId(row.rider_alarm_tone_id)
      ? row.rider_alarm_tone_id
      : DEFAULT_ALARM_SETTINGS.riderAlarmToneId,
    riderAlarmLoop:
      typeof row.rider_alarm_loop === 'boolean'
        ? row.rider_alarm_loop
        : DEFAULT_ALARM_SETTINGS.riderAlarmLoop,
    riderAlarmVolume: clampAlarmVolume(
      row.rider_alarm_volume,
      DEFAULT_ALARM_SETTINGS.riderAlarmVolume
    ),
    shopAlarmEnabled:
      typeof row.shop_alarm_enabled === 'boolean'
        ? row.shop_alarm_enabled
        : DEFAULT_ALARM_SETTINGS.shopAlarmEnabled,
    shopAlarmToneId: isValidAlarmToneId(row.shop_alarm_tone_id)
      ? row.shop_alarm_tone_id
      : DEFAULT_ALARM_SETTINGS.shopAlarmToneId,
    shopAlarmLoop:
      typeof row.shop_alarm_loop === 'boolean'
        ? row.shop_alarm_loop
        : DEFAULT_ALARM_SETTINGS.shopAlarmLoop,
    shopAlarmVolume: clampAlarmVolume(
      row.shop_alarm_volume,
      DEFAULT_ALARM_SETTINGS.shopAlarmVolume
    ),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

function readCachedAlarmSettings(): AppAlarmSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALARM_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppAlarmSettings>;
    return {
      riderAlarmEnabled:
        typeof parsed.riderAlarmEnabled === 'boolean'
          ? parsed.riderAlarmEnabled
          : DEFAULT_ALARM_SETTINGS.riderAlarmEnabled,
      riderAlarmToneId: isValidAlarmToneId(parsed.riderAlarmToneId)
        ? parsed.riderAlarmToneId
        : DEFAULT_ALARM_SETTINGS.riderAlarmToneId,
      riderAlarmLoop:
        typeof parsed.riderAlarmLoop === 'boolean'
          ? parsed.riderAlarmLoop
          : DEFAULT_ALARM_SETTINGS.riderAlarmLoop,
      riderAlarmVolume: clampAlarmVolume(
        parsed.riderAlarmVolume,
        DEFAULT_ALARM_SETTINGS.riderAlarmVolume
      ),
      shopAlarmEnabled:
        typeof parsed.shopAlarmEnabled === 'boolean'
          ? parsed.shopAlarmEnabled
          : DEFAULT_ALARM_SETTINGS.shopAlarmEnabled,
      shopAlarmToneId: isValidAlarmToneId(parsed.shopAlarmToneId)
        ? parsed.shopAlarmToneId
        : DEFAULT_ALARM_SETTINGS.shopAlarmToneId,
      shopAlarmLoop:
        typeof parsed.shopAlarmLoop === 'boolean'
          ? parsed.shopAlarmLoop
          : DEFAULT_ALARM_SETTINGS.shopAlarmLoop,
      shopAlarmVolume: clampAlarmVolume(
        parsed.shopAlarmVolume,
        DEFAULT_ALARM_SETTINGS.shopAlarmVolume
      ),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { ...DEFAULT_ALARM_SETTINGS };
  }
}

function cacheAlarmSettings(next: AppAlarmSettings) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function useAlarmSettings(enabled: boolean) {
  const [alarmSettings, setAlarmSettings] = useState<AppAlarmSettings>(() =>
    typeof window !== 'undefined' ? readCachedAlarmSettings() : { ...DEFAULT_ALARM_SETTINGS }
  );
  const [alarmSchemaError, setAlarmSchemaError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadAlarmSettings = useCallback(async () => {
    const { data, error } = await supabase
      .from('app_alarm_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (error) {
      if (isSchemaMissingError(error) || isPermissionDeniedError(error)) {
        setAlarmSchemaError(error.message || 'app_alarm_settings table missing');
      }
      setLoading(false);
      return;
    }

    setAlarmSchemaError('');
    if (data) {
      const mapped = mapAlarmSettingsRow(data as Record<string, unknown>);
      setAlarmSettings(mapped);
      cacheAlarmSettings(mapped);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;

    void loadAlarmSettings();

    const channel = supabase
      .channel(`alarm-settings-sync-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_alarm_settings' },
        (payload) => {
          if (!active) return;
          const raw = payload.new as Record<string, unknown> | undefined;
          if (raw && (raw.rider_alarm_tone_id || raw.shop_alarm_tone_id)) {
            const mapped = mapAlarmSettingsRow(raw);
            setAlarmSettings(mapped);
            cacheAlarmSettings(mapped);
            setAlarmSchemaError('');
          } else {
            void loadAlarmSettings();
          }
        }
      )
      .subscribe();

    const handleWake = () => {
      if (document.visibilityState === 'visible') {
        void loadAlarmSettings();
      }
    };
    window.addEventListener('online', handleWake);
    document.addEventListener('visibilitychange', handleWake);

    return () => {
      active = false;
      window.removeEventListener('online', handleWake);
      document.removeEventListener('visibilitychange', handleWake);
      supabase.removeChannel(channel);
    };
  }, [enabled, loadAlarmSettings]);

  const saveAlarmSettings = useCallback(async (next: AppAlarmSettings) => {
    const clean: AppAlarmSettings = {
      riderAlarmEnabled: Boolean(next.riderAlarmEnabled),
      riderAlarmToneId: isValidAlarmToneId(next.riderAlarmToneId)
        ? next.riderAlarmToneId
        : DEFAULT_ALARM_SETTINGS.riderAlarmToneId,
      riderAlarmLoop: Boolean(next.riderAlarmLoop),
      riderAlarmVolume: clampAlarmVolume(next.riderAlarmVolume, 0.85),
      shopAlarmEnabled: Boolean(next.shopAlarmEnabled),
      shopAlarmToneId: isValidAlarmToneId(next.shopAlarmToneId)
        ? next.shopAlarmToneId
        : DEFAULT_ALARM_SETTINGS.shopAlarmToneId,
      shopAlarmLoop: Boolean(next.shopAlarmLoop),
      shopAlarmVolume: clampAlarmVolume(next.shopAlarmVolume, 0.85),
      updatedAt: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('app_alarm_settings')
      .upsert(
        {
          id: 'default',
          rider_alarm_enabled: clean.riderAlarmEnabled,
          rider_alarm_tone_id: clean.riderAlarmToneId,
          rider_alarm_loop: clean.riderAlarmLoop,
          rider_alarm_volume: clean.riderAlarmVolume,
          shop_alarm_enabled: clean.shopAlarmEnabled,
          shop_alarm_tone_id: clean.shopAlarmToneId,
          shop_alarm_loop: clean.shopAlarmLoop,
          shop_alarm_volume: clean.shopAlarmVolume,
          updated_at: clean.updatedAt,
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();

    if (error) {
      if (isSchemaMissingError(error) || isPermissionDeniedError(error)) {
        setAlarmSchemaError(error.message || 'app_alarm_settings table missing');
      }
      throw error;
    }

    const mapped = data ? mapAlarmSettingsRow(data as Record<string, unknown>) : clean;
    setAlarmSchemaError('');
    setAlarmSettings(mapped);
    cacheAlarmSettings(mapped);
    return mapped;
  }, []);

  return {
    alarmSettings,
    setAlarmSettings,
    alarmSchemaError,
    loading,
    reloadAlarmSettings: loadAlarmSettings,
    saveAlarmSettings,
  };
}
