output "instance_public_ip" {
  description = "Public IP address of the Ponte server — add A records for ponteapp.io and api.ponteapp.io pointing here"
  value       = oci_core_instance.ponte.public_ip
}

output "ssh_command" {
  description = "SSH command to connect to the instance"
  value       = "ssh ubuntu@${oci_core_instance.ponte.public_ip}"
}
