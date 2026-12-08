# Student location directory

The data is a snapshot of the Government of India Local Government Directory
(https://lgdirectory.gov.in/), sourced from the 2026-12-08 public LGD archive
(https://ramseraph.github.io/opendata/lgd/). The states, districts, subdistricts
and villages Parquet downloads were checked against the archive SHA-256 hashes.

The index stores LGD codes as strings. District rows include their state code,
and sub-district rows include their district code. Each compressed state file
maps sub-district codes to arrays of village codes and names. Village rows
retain the directory names and are checked against their parent hierarchy.
Students can enter a town or an unlisted village under their chosen sub-district.
