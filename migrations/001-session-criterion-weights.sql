BEGIN;

-- NULL identifies sessions whose common weights still need to be configured.
ALTER TABLE session_criteria ADD COLUMN IF NOT EXISTS weight NUMERIC(8,4)
    CHECK (weight >= 0 AND weight <> 'NaN'::numeric);

-- The shared trigger also runs on rows without id or user_id columns.
CREATE OR REPLACE FUNCTION spk_guard_child() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
    row_data jsonb;
    session_uuid uuid;
    member_uuid uuid;
    session_status text;
    member_status text;
    criterion_scale text;
BEGIN
    IF TG_OP = 'DELETE' THEN row_data := to_jsonb(OLD);
    ELSE row_data := to_jsonb(NEW); END IF;
    session_uuid := (row_data->>'session_id')::uuid;
    IF TG_OP = 'UPDATE' THEN
        IF NEW.session_id IS DISTINCT FROM OLD.session_id THEN
            RAISE EXCEPTION 'Cannot move data to another session' USING ERRCODE='23514';
        END IF;
        IF row_data ? 'member_id' AND row_data->>'member_id' IS DISTINCT FROM to_jsonb(OLD)->>'member_id' THEN
            RAISE EXCEPTION 'Input owner is immutable' USING ERRCODE='23514';
        END IF;
        IF TG_TABLE_NAME = 'session_members' AND
          (row_data->>'id' IS DISTINCT FROM to_jsonb(OLD)->>'id' OR
           row_data->>'user_id' IS DISTINCT FROM to_jsonb(OLD)->>'user_id') THEN
            RAISE EXCEPTION 'Member identity is immutable' USING ERRCODE='23514';
        END IF;
    END IF;
    SELECT status INTO session_status FROM decision_sessions
        WHERE id = session_uuid FOR UPDATE;
    IF session_status = 'locked' THEN
        RAISE EXCEPTION 'Final session cannot be changed' USING ERRCODE='23514';
    END IF;
    IF TG_TABLE_NAME IN ('calculation_snapshots','topsis_results','borda_results')
       AND TG_OP <> 'INSERT' THEN
        RAISE EXCEPTION 'Immutable calculation history; create a new calc_run' USING ERRCODE='23514';
    END IF;
    IF TG_TABLE_NAME IN ('ratings','dm_weights') THEN
        member_uuid := (row_data->>'member_id')::uuid;
        SELECT status INTO member_status FROM session_members
            WHERE session_id = session_uuid AND id = member_uuid FOR UPDATE;
        IF member_status = 'submitted' THEN
            RAISE EXCEPTION 'Inputs already submitted; reopen member first' USING ERRCODE='23514';
        END IF;
    END IF;
    IF TG_TABLE_NAME = 'ratings' AND TG_OP <> 'DELETE' THEN
        SELECT scale_type INTO criterion_scale FROM criteria
            WHERE id = (row_data->>'criterion_id')::uuid FOR SHARE;
        IF criterion_scale = 'ordinal' AND
           ((row_data->>'value')::numeric NOT BETWEEN 1 AND 5 OR
            trunc((row_data->>'value')::numeric) <> (row_data->>'value')::numeric) THEN
            RAISE EXCEPTION 'Ordinal rating must be an integer from 1 to 5' USING ERRCODE='23514';
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;

COMMIT;
