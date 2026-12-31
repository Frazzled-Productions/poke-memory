# Keep multiplicity and symbol identity, ignoring line shifts and report order.
[.issues[] | .file as $file | del(.file, .owners) | to_entries[]
 | .key as $kind | .value[]
 | [$kind, $file, (if type == "array" then map(.name) | sort else .name end)]
 | @json] | sort[]
