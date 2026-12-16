-- Link sem senha porém seguro por Unidade de Saúde (token criptográfico por unidade + pausa/rotação pela coordenação)

-- 1. Colunas de segurança do link em health_units
ALTER TABLE public.health_units
  ADD COLUMN IF NOT EXISTS implanon_token text,
  ADD COLUMN IF NOT EXISTS implanon_link_enabled boolean NOT NULL DEFAULT true;

UPDATE public.health_units
SET implanon_token = encode(extensions.gen_random_bytes(9), 'hex')
WHERE implanon_token IS NULL OR trim(implanon_token) = '';

ALTER TABLE public.health_units
  ALTER COLUMN implanon_token SET DEFAULT encode(extensions.gen_random_bytes(9), 'hex');

CREATE UNIQUE INDEX IF NOT EXISTS idx_health_units_implanon_token
  ON public.health_units(implanon_token);

-- Garante que novas unidades sempre recebam token secreto caso venha vazio
CREATE OR REPLACE FUNCTION public.sync_health_unit_slug()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_base text;
  v_candidate text;
  v_suffix int := 2;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.name IS DISTINCT FROM OLD.name OR NEW.slug IS NULL OR trim(NEW.slug) = '' THEN
    v_base := public.slugify_unit_name(NEW.name);
  ELSE
    v_base := public.slugify_unit_name(NEW.slug);
  END IF;

  IF v_base = '' THEN
    v_base := 'unidade';
  END IF;

  v_candidate := v_base;
  WHILE EXISTS (
    SELECT 1 FROM public.health_units hu
    WHERE hu.slug = v_candidate
      AND (TG_OP = 'INSERT' OR hu.id <> NEW.id)
  ) LOOP
    v_candidate := v_base || '-' || v_suffix::text;
    v_suffix := v_suffix + 1;
  END LOOP;

  NEW.slug := v_candidate;

  IF NEW.implanon_token IS NULL OR trim(NEW.implanon_token) = '' THEN
    NEW.implanon_token := encode(extensions.gen_random_bytes(9), 'hex');
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Função auxiliar interna para validar (slug + token secreto + link ativo)
CREATE OR REPLACE FUNCTION public.resolve_valid_public_unit(
  p_unit_slug text,
  p_unit_token text
)
RETURNS public.health_units
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slug text := public.slugify_unit_name(p_unit_slug);
  v_token text := lower(trim(coalesce(p_unit_token, '')));
  v_unit public.health_units%ROWTYPE;
BEGIN
  IF v_slug = '' OR length(v_token) < 12 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_unit
  FROM public.health_units
  WHERE slug = v_slug
    AND lower(implanon_token) = v_token
    AND implanon_link_enabled = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN v_unit;
END;
$$;

-- Remove assinaturas antigas sem token para impedir acesso apenas pelo nome da unidade
DROP FUNCTION IF EXISTS public.public_get_unit_implanon(text);
DROP FUNCTION IF EXISTS public.public_search_unit_patients(text, text);
DROP FUNCTION IF EXISTS public.public_create_unit_implanon(text, uuid, text, text, text, date, text, text);
DROP FUNCTION IF EXISTS public.public_update_unit_implanon(text, uuid, text, date, text, text, text, date, text, text, text, text);

-- 3. RPC: Listar dados da unidade + registros de Implanon (exige slug + token válido)
CREATE OR REPLACE FUNCTION public.public_get_unit_implanon(
  p_unit_slug text,
  p_unit_token text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit public.health_units%ROWTYPE;
  v_records jsonb;
BEGIN
  v_unit := public.resolve_valid_public_unit(p_unit_slug, p_unit_token);
  IF v_unit.id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'patient_id', r.patient_id,
        'status', r.status,
        'released_at', r.released_at,
        'applied_at', r.applied_at,
        'lot', r.lot,
        'lot_expiry', r.lot_expiry,
        'expected_removal_at', r.expected_removal_at,
        'removed_at', r.removed_at,
        'removal_reason', r.removal_reason,
        'professional', r.professional,
        'application_site', r.application_site,
        'dum', r.dum,
        'health_unit_id', r.health_unit_id,
        'notes', r.notes,
        'last_action_source', r.last_action_source,
        'created_at', r.created_at,
        'updated_at', r.updated_at,
        'patient', jsonb_build_object(
          'id', p.id,
          'name', p.name,
          'sus_card', p.sus_card,
          'cpf', p.cpf,
          'phone', p.phone,
          'psf', p.psf,
          'acs', p.acs,
          'dob', p.dob,
          'address', p.address,
          'neighborhood', p.neighborhood
        )
      )
      ORDER BY r.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_records
  FROM public.implanon_records r
  JOIN public.patients p ON p.id = r.patient_id
  WHERE r.health_unit_id = v_unit.id
     OR public.normalize_pt_name(p.psf) = public.normalize_pt_name(v_unit.name);

  RETURN jsonb_build_object(
    'unit', jsonb_build_object(
      'id', v_unit.id,
      'name', v_unit.name,
      'address', v_unit.address,
      'slug', v_unit.slug
    ),
    'records', v_records
  );
END;
$$;

-- 4. RPC: Autocomplete restrito às pacientes da própria unidade (exige slug + token válido)
CREATE OR REPLACE FUNCTION public.public_search_unit_patients(
  p_unit_slug text,
  p_unit_token text,
  p_query text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit public.health_units%ROWTYPE;
  v_norm_q text := public.normalize_pt_name(p_query);
  v_digits text := regexp_replace(coalesce(p_query, ''), '\D', '', 'g');
  v_result jsonb;
BEGIN
  IF length(v_norm_q) < 2 THEN
    RETURN '[]'::jsonb;
  END IF;

  v_unit := public.resolve_valid_public_unit(p_unit_slug, p_unit_token);
  IF v_unit.id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', sub.id,
        'name', sub.name,
        'cpf', sub.cpf,
        'sus_card', sub.sus_card,
        'phone', sub.phone,
        'dob', sub.dob,
        'psf', sub.psf
      )
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM (
    SELECT p.id, p.name, p.cpf, p.sus_card, p.phone, p.dob, p.psf
    FROM public.patients p
    WHERE (
      p.health_unit_id = v_unit.id
      OR public.normalize_pt_name(p.psf) = public.normalize_pt_name(v_unit.name)
    )
    AND (
      public.normalize_pt_name(p.name) LIKE '%' || v_norm_q || '%'
      OR (length(v_digits) >= 3 AND regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') LIKE '%' || v_digits || '%')
      OR (length(v_digits) >= 3 AND regexp_replace(coalesce(p.sus_card, ''), '\D', '', 'g') LIKE '%' || v_digits || '%')
    )
    ORDER BY p.name ASC
    LIMIT 10
  ) sub;

  RETURN v_result;
END;
$$;

-- 5. RPC: Cadastrar solicitação na fila ('pending') OU registrar paciente que já usa Implanon aplicado ('applied' para monitorar validade)
CREATE OR REPLACE FUNCTION public.public_create_unit_implanon(
  p_unit_slug text,
  p_unit_token text,
  p_patient_id uuid DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_cpf text DEFAULT NULL,
  p_sus_card text DEFAULT NULL,
  p_dob date DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_already_applied_at date DEFAULT NULL,
  p_lot text DEFAULT NULL,
  p_professional text DEFAULT NULL,
  p_application_site text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit public.health_units%ROWTYPE;
  v_clean_name text := upper(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
  v_norm_name text := public.normalize_pt_name(p_name);
  v_cpf text := NULLIF(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), '');
  v_sus text := NULLIF(regexp_replace(coalesce(p_sus_card, ''), '\D', '', 'g'), '');
  v_phone text := NULLIF(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_patient_id uuid := NULL;
  v_reused boolean := false;
  v_record_id uuid;
  v_status text := 'pending';
  v_expected_removal date := NULL;
BEGIN
  v_unit := public.resolve_valid_public_unit(p_unit_slug, p_unit_token);
  IF v_unit.id IS NULL THEN
    RAISE EXCEPTION 'Link inválido, expirado ou pausado pela coordenação.';
  END IF;

  IF v_clean_name = '' AND p_patient_id IS NULL THEN
    RAISE EXCEPTION 'Informe o nome da paciente.';
  END IF;

  IF p_already_applied_at IS NOT NULL AND p_already_applied_at > CURRENT_DATE THEN
    RAISE EXCEPTION 'A data de aplicação não pode ser no futuro.';
  END IF;

  -- 1) Paciente selecionada do autocomplete da unidade
  IF p_patient_id IS NOT NULL THEN
    SELECT p.id INTO v_patient_id
    FROM public.patients p
    WHERE p.id = p_patient_id
      AND (
        p.health_unit_id = v_unit.id
        OR public.normalize_pt_name(p.psf) = public.normalize_pt_name(v_unit.name)
      )
    LIMIT 1;

    IF v_patient_id IS NOT NULL THEN
      v_reused := true;
    END IF;
  END IF;

  -- 2) Deduplicação silenciosa no servidor
  IF v_patient_id IS NULL AND v_cpf IS NOT NULL AND length(v_cpf) = 11 THEN
    SELECT p.id INTO v_patient_id
    FROM public.patients p
    WHERE regexp_replace(coalesce(p.cpf, ''), '\D', '', 'g') = v_cpf
    LIMIT 1;
    IF v_patient_id IS NOT NULL THEN v_reused := true; END IF;
  END IF;

  IF v_patient_id IS NULL AND v_sus IS NOT NULL AND length(v_sus) >= 15 THEN
    SELECT p.id INTO v_patient_id
    FROM public.patients p
    WHERE regexp_replace(coalesce(p.sus_card, ''), '\D', '', 'g') = v_sus
    LIMIT 1;
    IF v_patient_id IS NOT NULL THEN v_reused := true; END IF;
  END IF;

  IF v_patient_id IS NULL AND v_norm_name <> '' THEN
    SELECT p.id INTO v_patient_id
    FROM public.patients p
    WHERE public.normalize_pt_name(p.name) = v_norm_name
      AND (
        (p_dob IS NOT NULL AND p.dob = p_dob)
        OR (
          public.normalize_pt_name(p.psf) = public.normalize_pt_name(v_unit.name)
          AND (p.dob IS NULL OR p_dob IS NULL)
        )
      )
    ORDER BY (p.dob = p_dob) DESC NULLS LAST, p.created_at ASC
    LIMIT 1;
    IF v_patient_id IS NOT NULL THEN v_reused := true; END IF;
  END IF;

  -- 3) Atualiza ou cria cadastro da paciente
  IF v_patient_id IS NOT NULL THEN
    UPDATE public.patients
    SET
      cpf = COALESCE(NULLIF(trim(cpf), ''), v_cpf),
      sus_card = COALESCE(NULLIF(trim(sus_card), ''), v_sus),
      dob = COALESCE(dob, p_dob),
      phone = COALESCE(v_phone, phone),
      psf = COALESCE(NULLIF(trim(psf), ''), v_unit.name),
      health_unit_id = COALESCE(health_unit_id, v_unit.id)
    WHERE id = v_patient_id;
  ELSE
    INSERT INTO public.patients (name, cpf, sus_card, dob, phone, psf, health_unit_id)
    VALUES (v_clean_name, v_cpf, v_sus, p_dob, v_phone, v_unit.name, v_unit.id)
    RETURNING id INTO v_patient_id;
  END IF;

  -- 4) Evita duplicidade de registro ativo
  IF EXISTS (
    SELECT 1 FROM public.implanon_records r
    WHERE r.patient_id = v_patient_id
      AND r.status IN ('pending', 'released', 'applied')
  ) THEN
    RAISE EXCEPTION 'Esta paciente já possui um registro de Implanon ativo ou na fila.';
  END IF;

  IF p_already_applied_at IS NOT NULL THEN
    v_status := 'applied';
    v_expected_removal := (p_already_applied_at + interval '3 years')::date;
  END IF;

  INSERT INTO public.implanon_records (
    patient_id,
    status,
    applied_at,
    expected_removal_at,
    lot,
    professional,
    application_site,
    health_unit_id,
    notes,
    last_action_source
  )
  VALUES (
    v_patient_id,
    v_status,
    p_already_applied_at,
    v_expected_removal,
    NULLIF(trim(coalesce(p_lot, '')), ''),
    NULLIF(trim(coalesce(p_professional, '')), ''),
    NULLIF(trim(coalesce(p_application_site, '')), ''),
    v_unit.id,
    NULLIF(trim(coalesce(p_notes, '')), ''),
    v_unit.name
  )
  RETURNING id INTO v_record_id;

  RETURN jsonb_build_object(
    'record_id', v_record_id,
    'patient_id', v_patient_id,
    'reused', v_reused,
    'status', v_status
  );
END;
$$;

-- 6. RPC: Atualizar registro pela unidade (aplicar quando liberado, retirar quando aplicado, editar informações)
CREATE OR REPLACE FUNCTION public.public_update_unit_implanon(
  p_unit_slug text,
  p_unit_token text,
  p_record_id uuid,
  p_action text,
  p_action_date date DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_cpf text DEFAULT NULL,
  p_sus_card text DEFAULT NULL,
  p_dob date DEFAULT NULL,
  p_lot text DEFAULT NULL,
  p_professional text DEFAULT NULL,
  p_application_site text DEFAULT NULL,
  p_removal_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit public.health_units%ROWTYPE;
  v_rec public.implanon_records%ROWTYPE;
  v_pat public.patients%ROWTYPE;
  v_date date := COALESCE(p_action_date, CURRENT_DATE);
  v_cpf text := NULLIF(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), '');
  v_sus text := NULLIF(regexp_replace(coalesce(p_sus_card, ''), '\D', '', 'g'), '');
  v_phone text := NULLIF(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
BEGIN
  v_unit := public.resolve_valid_public_unit(p_unit_slug, p_unit_token);
  IF v_unit.id IS NULL THEN
    RAISE EXCEPTION 'Link inválido, expirado ou pausado pela coordenação.';
  END IF;

  SELECT r.* INTO v_rec
  FROM public.implanon_records r
  JOIN public.patients p ON p.id = r.patient_id
  WHERE r.id = p_record_id
    AND (
      r.health_unit_id = v_unit.id
      OR public.normalize_pt_name(p.psf) = public.normalize_pt_name(v_unit.name)
    )
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro não encontrado nesta unidade de saúde.';
  END IF;

  SELECT * INTO v_pat FROM public.patients WHERE id = v_rec.patient_id;

  IF p_action = 'apply' THEN
    IF v_rec.status = 'pending' THEN
      RAISE EXCEPTION 'Este Implanon ainda aguarda liberação da coordenação central.';
    ELSIF v_rec.status <> 'released' THEN
      RAISE EXCEPTION 'Apenas registros liberados podem receber confirmação de aplicação.';
    END IF;

    UPDATE public.implanon_records
    SET
      status = 'applied',
      applied_at = v_date,
      expected_removal_at = (v_date + interval '3 years')::date,
      lot = COALESCE(NULLIF(trim(coalesce(p_lot, '')), ''), lot),
      professional = COALESCE(NULLIF(trim(coalesce(p_professional, '')), ''), professional),
      application_site = COALESCE(NULLIF(trim(coalesce(p_application_site, '')), ''), application_site),
      notes = COALESCE(NULLIF(trim(coalesce(p_notes, '')), ''), notes),
      health_unit_id = COALESCE(health_unit_id, v_unit.id),
      last_action_source = v_unit.name
    WHERE id = v_rec.id;

  ELSIF p_action = 'remove' THEN
    IF v_rec.status <> 'applied' THEN
      RAISE EXCEPTION 'Apenas registros aplicados podem ter retirada registrada.';
    END IF;

    UPDATE public.implanon_records
    SET
      status = 'removed',
      removed_at = v_date,
      removal_reason = COALESCE(NULLIF(trim(coalesce(p_removal_reason, '')), ''), removal_reason),
      notes = COALESCE(NULLIF(trim(coalesce(p_notes, '')), ''), notes),
      last_action_source = v_unit.name
    WHERE id = v_rec.id;

  ELSIF p_action = 'edit_info' THEN
    UPDATE public.implanon_records
    SET
      notes = CASE WHEN p_notes IS NOT NULL THEN NULLIF(trim(p_notes), '') ELSE notes END,
      lot = CASE WHEN p_lot IS NOT NULL THEN NULLIF(trim(p_lot), '') ELSE lot END,
      professional = CASE WHEN p_professional IS NOT NULL THEN NULLIF(trim(p_professional), '') ELSE professional END,
      application_site = CASE WHEN p_application_site IS NOT NULL THEN NULLIF(trim(p_application_site), '') ELSE application_site END,
      last_action_source = v_unit.name
    WHERE id = v_rec.id;

    UPDATE public.patients
    SET
      phone = CASE WHEN p_phone IS NOT NULL THEN v_phone ELSE phone END,
      cpf = CASE WHEN p_cpf IS NOT NULL AND v_cpf IS NOT NULL THEN v_cpf ELSE cpf END,
      sus_card = CASE WHEN p_sus_card IS NOT NULL AND v_sus IS NOT NULL THEN v_sus ELSE sus_card END,
      dob = COALESCE(p_dob, dob)
    WHERE id = v_pat.id;

  ELSE
    RAISE EXCEPTION 'Ação não permitida pelo link da unidade.';
  END IF;

  RETURN jsonb_build_object('ok', true, 'record_id', v_rec.id);
END;
$$;

-- 7. RPCs exclusivas da coordenação autenticada: girar token (revogar link antigo) e pausar/ativar link
CREATE OR REPLACE FUNCTION public.regenerate_unit_implanon_token(p_unit_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_token text;
BEGIN
  IF NOT public.is_approved_member(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  v_new_token := encode(extensions.gen_random_bytes(9), 'hex');

  UPDATE public.health_units
  SET implanon_token = v_new_token,
      implanon_link_enabled = true
  WHERE id = p_unit_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unidade não encontrada.';
  END IF;

  RETURN v_new_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_unit_implanon_link_enabled(
  p_unit_id uuid,
  p_enabled boolean
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_approved_member(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado.';
  END IF;

  UPDATE public.health_units
  SET implanon_link_enabled = coalesce(p_enabled, true)
  WHERE id = p_unit_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unidade não encontrada.';
  END IF;

  RETURN coalesce(p_enabled, true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.public_get_unit_implanon(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_search_unit_patients(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_create_unit_implanon(text, text, uuid, text, text, text, date, text, text, date, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.public_update_unit_implanon(text, text, uuid, text, date, text, text, text, text, date, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.regenerate_unit_implanon_token(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_unit_implanon_link_enabled(uuid, boolean) TO authenticated;
