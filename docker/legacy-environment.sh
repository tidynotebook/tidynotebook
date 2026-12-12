# Sourced by entrypoint.sh and init.sh.
#
# Installations set up before the rename set their settings with the
# NOTESAPP_ prefix. For each one whose TIDYNOTEBOOK_ name is not set, this
# exports the TIDYNOTEBOOK_ name with the same value, so the new name wins
# when both are set. It prints nothing: the Node process that starts next
# names the old settings in one warning. The sed pattern lets only letters,
# digits and underscores reach eval.
adopt_legacy_environment() {
  for legacy_suffix in $(env | sed -n 's/^NOTESAPP_\([A-Za-z0-9_]*\)=.*/\1/p' | sort -u); do
    eval "legacy_set=\${NOTESAPP_$legacy_suffix+set}"
    eval "new_set=\${TIDYNOTEBOOK_$legacy_suffix+set}"
    if [ "$legacy_set" = set ] && [ "$new_set" != set ]; then
      eval "TIDYNOTEBOOK_$legacy_suffix=\$NOTESAPP_$legacy_suffix"
      export "TIDYNOTEBOOK_$legacy_suffix"
    fi
  done
}
