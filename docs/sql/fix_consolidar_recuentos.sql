-- ============================================================================
-- Hotelab · Corrección integral de public.consolidar_recuentos
-- Alinea 100% de las columnas al esquema real de:
--   recuentos, recuento_prealtas, recuento_articulos,
--   recuento_parciales, recuento_fotografias y recuento_historial.
-- No borra ni modifica datos existentes.
-- Proyecto Supabase: dhcwsqgnbkcoxlrlatey
-- ============================================================================

CREATE OR REPLACE FUNCTION public.consolidar_recuentos(
  p_recuento_ids uuid[],
  p_nombre text,
  p_responsable text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_new_id UUID;
  v_tipo TEXT;
  v_unidad TEXT;
  v_src RECORD;
  v_rec_art RECORD;
  v_new_rec_art_id UUID;
  v_parcial RECORD;
  v_foto RECORD;
  v_new_parcial_id UUID;
  v_prealta RECORD;
  v_new_prealta_id UUID;
  v_map_prealtas JSONB := '{}'::jsonb;
  v_total_parciales INT := 0;
BEGIN
  IF NOT public.es_editor() THEN
    RAISE EXCEPTION 'No autorizado para consolidar recuentos';
  END IF;

  IF p_recuento_ids IS NULL OR array_length(p_recuento_ids, 1) < 2 THEN
    RAISE EXCEPTION 'Seleccioná al menos 2 recuentos abiertos para consolidar';
  END IF;

  IF trim(coalesce(p_nombre, '')) = '' THEN
    RAISE EXCEPTION 'El nombre del recuento consolidado es obligatorio';
  END IF;

  -- 1. Validar que todos los recuentos existan y estén abiertos
  IF EXISTS (
    SELECT 1
    FROM unnest(p_recuento_ids) AS u(id)
    LEFT JOIN public.recuentos r ON r.id = u.id
    WHERE r.id IS NULL OR r.estado <> 'abierto'
  ) THEN
    RAISE EXCEPTION 'Todos los recuentos a consolidar deben existir y estar abiertos';
  END IF;

  -- 2. Validar homogeneidad de tipo y unidad de negocio
  IF (
    SELECT count(DISTINCT coalesce(tipo, 'bienes_uso'))
    FROM public.recuentos
    WHERE id = ANY(p_recuento_ids)
  ) > 1 THEN
    RAISE EXCEPTION 'No se pueden consolidar recuentos de distinto tipo (Bienes de uso vs Insumos / Pre-elaborados)';
  END IF;

  SELECT
    coalesce(r.tipo, 'bienes_uso'),
    coalesce(r.unidad_negocio, 'HMS')
  INTO v_tipo, v_unidad
  FROM public.recuentos r
  WHERE r.id = ANY(p_recuento_ids)
  LIMIT 1;

  IF v_tipo = 'insumos_preelaborados' AND (
    SELECT count(DISTINCT coalesce(unidad_negocio, 'HMS'))
    FROM public.recuentos
    WHERE id = ANY(p_recuento_ids)
  ) > 1 THEN
    RAISE EXCEPTION 'No se pueden consolidar recuentos de insumos de distinta unidad de negocio (HMS vs MWR)';
  END IF;

  -- 3. Crear el nuevo recuento consolidado (abierto)
  INSERT INTO public.recuentos (
    nombre,
    responsable,
    tipo,
    unidad_negocio,
    estado,
    creado_por,
    es_consolidado,
    recuentos_origen
  )
  VALUES (
    trim(p_nombre),
    nullif(trim(coalesce(p_responsable, '')), ''),
    v_tipo,
    v_unidad,
    'abierto',
    auth.uid(),
    true,
    p_recuento_ids
  )
  RETURNING id INTO v_new_id;

  -- 4. Copiar pre-altas (y sus fotos directas sin parcial) mapeando ID viejo -> ID nuevo
  FOR v_prealta IN
    SELECT *
    FROM public.recuento_prealtas
    WHERE recuento_id = ANY(p_recuento_ids)
    ORDER BY creado_en ASC
  LOOP
    INSERT INTO public.recuento_prealtas (
      recuento_id,
      codigo_provisorio,
      descripcion,
      categoria,
      estado,
      articulo_codigo,
      creado_por,
      creado_en
    )
    VALUES (
      v_new_id,
      v_prealta.codigo_provisorio,
      v_prealta.descripcion,
      v_prealta.categoria,
      v_prealta.estado,
      v_prealta.articulo_codigo,
      v_prealta.creado_por,
      v_prealta.creado_en
    )
    RETURNING id INTO v_new_prealta_id;

    v_map_prealtas := jsonb_set(
      v_map_prealtas,
      ARRAY[v_prealta.id::text],
      to_jsonb(v_new_prealta_id::text)
    );

    -- Copiar fotografías asociadas directamente a la pre-alta (parcial_id IS NULL)
    FOR v_foto IN
      SELECT *
      FROM public.recuento_fotografias
      WHERE prealta_id = v_prealta.id AND parcial_id IS NULL
      ORDER BY creado_en ASC
    LOOP
      INSERT INTO public.recuento_fotografias (
        parcial_id,
        prealta_id,
        archivo,
        nombre_original,
        tipo_mime,
        creado_por,
        creado_en
      )
      VALUES (
        NULL,
        v_new_prealta_id,
        v_foto.archivo,
        v_foto.nombre_original,
        v_foto.tipo_mime,
        v_foto.creado_por,
        v_foto.creado_en
      );
    END LOOP;
  END LOOP;

  -- 5. Copiar artículos, parciales y fotografías de parciales preservando timestamps originales
  FOR v_rec_art IN
    SELECT ra.*, r.nombre AS origen_nombre
    FROM public.recuento_articulos ra
    JOIN public.recuentos r ON r.id = ra.recuento_id
    WHERE ra.recuento_id = ANY(p_recuento_ids)
    ORDER BY ra.creado_en ASC
  LOOP
    SELECT id INTO v_new_rec_art_id
    FROM public.recuento_articulos
    WHERE recuento_id = v_new_id
      AND (
        (v_rec_art.articulo_codigo IS NOT NULL AND articulo_codigo = v_rec_art.articulo_codigo)
        OR (
          v_rec_art.prealta_id IS NOT NULL
          AND prealta_id = (v_map_prealtas ->> v_rec_art.prealta_id::text)::uuid
        )
      )
    LIMIT 1;

    IF v_new_rec_art_id IS NULL THEN
      INSERT INTO public.recuento_articulos (
        recuento_id,
        articulo_codigo,
        prealta_id,
        ultimo_numero_parcial,
        creado_en
      )
      VALUES (
        v_new_id,
        v_rec_art.articulo_codigo,
        CASE
          WHEN v_rec_art.prealta_id IS NOT NULL
          THEN (v_map_prealtas ->> v_rec_art.prealta_id::text)::uuid
          ELSE NULL
        END,
        0,
        v_rec_art.creado_en
      )
      RETURNING id INTO v_new_rec_art_id;
    END IF;

    FOR v_parcial IN
      SELECT *
      FROM public.recuento_parciales
      WHERE recuento_articulo_id = v_rec_art.id
      ORDER BY creado_en ASC, numero ASC
    LOOP
      INSERT INTO public.recuento_parciales (
        recuento_articulo_id,
        numero,
        nombre,
        expresion,
        cantidad,
        observacion,
        creado_por,
        creado_en,
        actualizado_en
      )
      VALUES (
        v_new_rec_art_id,
        0,
        v_parcial.nombre,
        v_parcial.expresion,
        v_parcial.cantidad,
        CASE
          WHEN coalesce(trim(v_parcial.observacion), '') = ''
            THEN '[' || v_rec_art.origen_nombre || ']'
          ELSE v_parcial.observacion || ' [' || v_rec_art.origen_nombre || ']'
        END,
        v_parcial.creado_por,
        v_parcial.creado_en,
        coalesce(v_parcial.actualizado_en, v_parcial.creado_en)
      )
      RETURNING id INTO v_new_parcial_id;

      v_total_parciales := v_total_parciales + 1;

      -- Copiar referencias de fotografías de evidencia del parcial
      FOR v_foto IN
        SELECT *
        FROM public.recuento_fotografias
        WHERE parcial_id = v_parcial.id
        ORDER BY creado_en ASC
      LOOP
        INSERT INTO public.recuento_fotografias (
          parcial_id,
          prealta_id,
          archivo,
          nombre_original,
          tipo_mime,
          creado_por,
          creado_en
        )
        VALUES (
          v_new_parcial_id,
          CASE
            WHEN v_foto.prealta_id IS NOT NULL
            THEN (v_map_prealtas ->> v_foto.prealta_id::text)::uuid
            ELSE NULL
          END,
          v_foto.archivo,
          v_foto.nombre_original,
          v_foto.tipo_mime,
          v_foto.creado_por,
          v_foto.creado_en
        );
      END LOOP;
    END LOOP;
  END LOOP;

  -- 6. Pasar los recuentos individuales a estado 'consolidado' (solo lectura)
  PERFORM set_config('app.recuentos_consolidate_rpc', 'true', true);

  UPDATE public.recuentos
  SET
    estado = 'consolidado',
    consolidado_en_id = v_new_id
  WHERE id = ANY(p_recuento_ids);

  -- 7. Registrar trazabilidad en recuento_historial (esquema real)
  BEGIN
    INSERT INTO public.recuento_historial (
      recuento_id,
      entidad,
      entidad_id,
      accion,
      datos,
      usuario_id
    )
    VALUES (
      v_new_id,
      'recuento',
      v_new_id,
      'creacion_consolidado',
      jsonb_build_object(
        'recuentos_origen', p_recuento_ids,
        'total_parciales_copiados', v_total_parciales
      ),
      auth.uid()
    );

    FOR v_src IN
      SELECT id FROM public.recuentos WHERE id = ANY(p_recuento_ids)
    LOOP
      INSERT INTO public.recuento_historial (
        recuento_id,
        entidad,
        entidad_id,
        accion,
        datos,
        usuario_id
      )
      VALUES (
        v_src.id,
        'recuento',
        v_src.id,
        'consolidacion_origen',
        jsonb_build_object(
          'consolidado_id', v_new_id,
          'consolidado_nombre', trim(p_nombre)
        ),
        auth.uid()
      );
    END LOOP;
  EXCEPTION WHEN undefined_table OR undefined_column THEN
    NULL;
  END;

  RETURN v_new_id;
END;
$function$;
