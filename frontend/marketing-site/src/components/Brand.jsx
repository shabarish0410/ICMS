export default function Brand({ className = 'brand' }) {
  return <>
    <img className={className + ' light-logo'} src="/spark-light.webp" alt="SPARK Innovation Centre" />
    <img className={className + ' dark-logo'} src="/Logo.jpeg" alt="SPARK Innovation Centre" />
  </>
}
