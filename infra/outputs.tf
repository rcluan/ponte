output "instance_public_ip" {
  description = "Reserved public IP — use this for DNS A records (ponteapp.io and api.ponteapp.io)"
  value       = oci_core_public_ip.ponte.ip_address
}

output "ssh_command" {
  description = "SSH command to connect to the instance"
  value       = "ssh ubuntu@${oci_core_public_ip.ponte.ip_address}"
}
