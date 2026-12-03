-- Opslaan met alleen de wijziging (3-12-2026): een kleine wijziging wordt in de
-- database zelf toegepast, zodat de server niet bij elke opslag het hele project
-- (megabytes) ophaalt en terugschrijft. Zelfde regels als `apply` in
-- src/lib/songPatch.ts: met "v" zetten, zonder weghalen; het pad tot de laatste
-- stap moet bestaan, een plek in een lijst hoogstens net achter het eind. Past iets
-- niet, of is het daarna geen project meer (geen `sections`), dan een fout en
-- verandert er niets. Veilig om nogmaals te draaien.
CREATE OR REPLACE FUNCTION ohmydaw_patch(doc jsonb, ops jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  op jsonb;
  p text[];
  n int;
  parent jsonb;
  seg jsonb;
BEGIN
  FOR op IN SELECT value FROM jsonb_array_elements(ops) LOOP
    IF jsonb_typeof(op->'p') <> 'array' THEN RAISE EXCEPTION 'ohmydaw_patch: pad'; END IF;
    p := ARRAY(SELECT jsonb_array_elements_text(op->'p'));
    n := coalesce(cardinality(p), 0);
    IF n = 0 THEN
      IF NOT op ? 'v' THEN RAISE EXCEPTION 'ohmydaw_patch: het hele project weghalen'; END IF;
      doc := op->'v';
      CONTINUE;
    END IF;
    parent := CASE WHEN n = 1 THEN doc ELSE doc #> p[1:n-1] END;
    seg := op->'p'->(n - 1);
    IF parent IS NULL THEN RAISE EXCEPTION 'ohmydaw_patch: pad bestaat niet'; END IF;
    IF jsonb_typeof(parent) = 'array' THEN
      IF jsonb_typeof(seg) <> 'number' OR NOT op ? 'v' OR (seg #>> '{}')::numeric > jsonb_array_length(parent) THEN
        RAISE EXCEPTION 'ohmydaw_patch: plek in een lijst';
      END IF;
      doc := jsonb_set(doc, p, op->'v', true);
    ELSIF jsonb_typeof(parent) = 'object' THEN
      IF jsonb_typeof(seg) <> 'string' THEN RAISE EXCEPTION 'ohmydaw_patch: plek in een object'; END IF;
      IF op ? 'v' THEN doc := jsonb_set(doc, p, op->'v', true); ELSE doc := doc #- p; END IF;
    ELSE
      RAISE EXCEPTION 'ohmydaw_patch: geen lijst of object';
    END IF;
  END LOOP;
  -- Wat eruit komt moet nog een project zijn.
  IF jsonb_typeof(doc->'sections') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'ohmydaw_patch: geen project meer'; END IF;
  RETURN doc;
END $$;
