-- Meilleur effort d'un coureur sur un segment, avec ses temps de passage tous les 200 m (défi contre un ami).
-- Seulement des temps (ms depuis le début du segment) : ni GPS, ni FC, ni puissance. Visible des seuls amis.
-- Lié à users avec ON DELETE CASCADE (droit à l'effacement), exporté avec les données du compte.
CREATE TABLE IF NOT EXISTS segment_splits (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  route_id text NOT NULL,
  segment_id text NOT NULL,
  elapsed_ms integer NOT NULL CHECK (elapsed_ms > 0),
  splits_ms jsonb NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, route_id, segment_id)
);
