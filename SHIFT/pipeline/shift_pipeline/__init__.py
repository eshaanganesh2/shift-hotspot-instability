"""SHIFT analysis pipeline: from 311 reports to the precomputed data the app loads.

Stage 1 (raw reports -> aggregates)   aggregate.build_experiment  -> app/data/experiment.json
Stage 2 (aggregates -> derived views) derive.build_science         -> app/data/science.json
                                      derive.build_field           -> app/data/flags.json
Validation tables                     validation.build_tables      -> tests/validation/*.csv

"""
